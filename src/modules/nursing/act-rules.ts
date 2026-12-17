/**
 * Actes et soins prescrits par le médecin (pansement, injection, suture…) : règles PURES.
 * L'acte est choisi dans le catalogue des tarifs, avec une quantité. Le prix, la part de l'assureur et la part du patient
 * sont calculés par le moteur de facturation (assurance d'abord, sinon catégorie du patient) : rien n'est calculé ici.
 */
export type ActOrderStatus = 'active' | 'cancelled';

export interface ActLine {
  catalogItemId: string;
  code: string;
  label: string;
  /** Nombre de fois que l'acte doit être réalisé (entier). */
  quantity: number;
}

export interface ActOrder {
  id: string;
  number: string;
  patientId: string;
  patientName: string;
  consultationId?: string;
  prescriber: string;
  prescribedAt: string;
  status: ActOrderStatus;
  lines: ActLine[];
  note: string;
  /** Facture créée avec la prescription (même transaction). */
  invoiceId: string;
  cancellation?: { at: string; by: string; reason: string };
}

export class ActError extends Error {
  constructor(readonly code: string, readonly params: Record<string, string | number> = {}) {
    super(code);
    this.name = 'ActError';
  }
}
const fail = (code: string, params?: Record<string, string | number>): never => {
  throw new ActError(code, params);
};

export const MAX_ACT_QUANTITY = 99;

export function checkLines(lines: readonly { catalogItemId: string; code: string; label: string; quantity: number }[]): ActLine[] {
  if (lines.length === 0) fail('linesRequired');
  const seen = new Set<string>();
  return lines.map((l, index) => {
    if (!l.catalogItemId) fail('actRequired', { line: index + 1 });
    if (seen.has(l.catalogItemId)) fail('duplicateAct', { line: index + 1 });
    seen.add(l.catalogItemId);
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_ACT_QUANTITY) fail('quantityInvalid', { line: index + 1, max: MAX_ACT_QUANTITY });
    return { catalogItemId: l.catalogItemId, code: l.code, label: l.label, quantity: l.quantity };
  });
}

export function nextActNumber(existing: readonly Pick<ActOrder, 'number'>[], year: number): string {
  const prefix = `ACT-${year}-`;
  const last = existing.map((o) => o.number).filter((n) => n.startsWith(prefix)).map((n) => Number(n.slice(prefix.length))).filter(Number.isFinite);
  return `${prefix}${String(Math.max(0, ...last) + 1).padStart(5, '0')}`;
}

export function buildActOrder(input: {
  id: string; number: string; patientId: string; patientName: string; consultationId?: string;
  lines: readonly ActLine[]; note: string; by: string; now: string; invoiceId: string;
}): ActOrder {
  return {
    id: input.id, number: input.number, patientId: input.patientId, patientName: input.patientName,
    ...(input.consultationId ? { consultationId: input.consultationId } : {}),
    prescriber: input.by, prescribedAt: input.now, status: 'active', lines: checkLines(input.lines), note: input.note.trim(), invoiceId: input.invoiceId,
  };
}

export function cancelActOrder(order: ActOrder, input: { by: string; now: string; reason: string }, alreadyGiven: boolean): ActOrder {
  if (!input.reason.trim()) fail('reasonRequired');
  if (order.status === 'cancelled') fail('alreadyCancelled');
  if (alreadyGiven) fail('alreadyGiven');
  return { ...order, status: 'cancelled', cancellation: { at: input.now, by: input.by, reason: input.reason.trim() } };
}

/** Situation de paiement vue par l'infirmier : l'acte ne peut être réalisé que si le paiement est « à jour » pour ce patient. */
export interface ActPaymentGate {
  /** Catégorie du patient dispensée de payer avant (abonné, indigent…), ou patient hospitalisé. */
  waived: boolean;
  /** Reste dû par le patient (après la part de l'assureur). */
  patientBalance: number;
  creditAuthorized: boolean;
  cancelledInvoice: boolean;
}

export type ActPaymentState = 'paid' | 'waived' | 'credit' | 'unpaid' | 'invoiceCancelled';

export function paymentStateOf(gate: ActPaymentGate): ActPaymentState {
  if (gate.cancelledInvoice) return 'invoiceCancelled';
  if (gate.patientBalance <= 0) return 'paid';
  if (gate.waived) return 'waived';
  if (gate.creditAuthorized) return 'credit';
  return 'unpaid';
}

export const actCleared = (gate: ActPaymentGate): boolean => {
  const state = paymentStateOf(gate);
  return state === 'paid' || state === 'waived' || state === 'credit';
};
