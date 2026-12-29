/**
 * Demandes d'approvisionnement (règles pures). Circuit : le service demande → la logistique vérifie et accorde les quantités →
 * l'administration / la finance approuve et autorise un montant → la marchandise est réceptionnée dans le magasin central ou le dépôt du service.
 * La dépense du service naît à la réception, au montant réellement payé. Ce n'est pas une gestion d'états de besoin : seules la demande et ses validations sont tenues ici.
 */
import { isCost, isQty } from '../stores/store-rules';

export type SupplyStatus = 'submitted' | 'validated' | 'checked' | 'approved' | 'received' | 'rejected' | 'cancelled';
export type SupplyProblem =
  | 'subjectRequired' | 'storeRequired' | 'noLines' | 'duplicateLine' | 'quantityInvalid' | 'neededByInvalid' | 'itemUnknown' | 'storeUnknown' | 'pharmacyOwn' | 'unitUnknown'
  | 'priceRequired' | 'grantInvalid' | 'nothingGranted' | 'estimateInvalid' | 'amountRequired' | 'amountInvalid' | 'badStatus' | 'selfValidation' | 'sameValidator' | 'reasonRequired'
  | 'serviceRequired' | 'nothingReceived' | 'overGranted' | 'overAuthorized' | 'lotRequired' | 'costRequired' | 'notFound' | 'forbidden';

export interface SupplyLine {
  itemId: string; label: string; unit: string;
  /** Quantité demandée et quantité accordée par la logistique (unité de base). */
  requested: number; granted?: number;
  /** Prix estimé par unité de base (unités mineures), donné par la logistique. */
  estimate?: number;
  /** Réception : quantité reçue et prix de revient réel par unité de base. */
  received?: number; unitCost?: number;
}
export interface SupplyStep { by: string; byId: string; at: string; note?: string }
export interface SupplyRequest {
  id: string; number: string; status: SupplyStatus;
  /** Service demandeur (structure) et magasin de destination : magasin central ou dépôt du service. */
  unitId?: string; unitName?: string; toStoreId: string; toStoreName: string;
  subject: string; neededBy?: string; lines: SupplyLine[];
  created: SupplyStep; validated?: SupplyStep; checked?: SupplyStep; approved?: SupplyStep & { authorized: number };
  received?: SupplyStep & { lotNumber: string; reference?: string; supplierName?: string; amount: number; expenseId?: string };
  closed?: SupplyStep & { stage: 'rejected' | 'cancelled'; reason: string };
  /** Connecté : cette demande attend MA validation de service (calculé par le serveur). */
  canValidate?: boolean;
  /** Depense creee a l'approbation (API) : son montant est celui de l'approbation et ne change plus. */
  expenseId?: string;
}
/** Dépense d'un service (format proche de l'API : care_unit_id, montant en unités mineures). Créée « en attente » par la réception d'une demande : comme toute dépense, elle doit être validée (ou annulée) avant de compter dans les résultats. */
export interface ServiceExpense {
  id: string; unitId: string; amountMinor: number; currency: string; motif: string; doneOn: string; state: 'pending' | 'validated' | 'cancelled'; requestId: string; requestNumber: string; storeId: string; createdBy: string;
}

export const SUPPLY_ACTIVE: readonly SupplyStatus[] = ['submitted', 'validated', 'checked', 'approved'];

export function validateRequest(draft: { subject: string; toStoreId: string; neededBy?: string | undefined; lines: readonly { itemId: string; quantity: number; unitPrice?: number | undefined }[] }, today: string): SupplyProblem | null {
  if (draft.subject.trim() === '') return 'subjectRequired';
  if (draft.toStoreId === '') return 'storeRequired';
  if (draft.lines.length === 0) return 'noLines';
  if (new Set(draft.lines.map((l) => l.itemId)).size !== draft.lines.length) return 'duplicateLine';
  if (draft.lines.some((l) => !isQty(l.quantity))) return 'quantityInvalid';
  // Le prix unitaire n'est pas bloquant à la demande ; s'il est donné, il doit être valide.
  if (draft.lines.some((l) => l.unitPrice !== undefined && !isCost(l.unitPrice))) return 'estimateInvalid';
  if (draft.neededBy && draft.neededBy < today) return 'neededByInvalid';
  return null;
}

export type Grants = Readonly<Record<string, { granted: number; estimate?: number | undefined }>>;
/** Quantités accordées : chaque ligne reçoit une réponse (0 = refusée), jamais plus que demandé ; au moins une ligne accordée ; chaque ligne accordée a son prix fixé (celui de la demande ou celui de la vérification). */
export function validateGrants(lines: readonly SupplyLine[], grants: Grants): SupplyProblem | null {
  let any = false;
  for (const l of lines) {
    const g = grants[l.itemId];
    if (!g || !Number.isFinite(g.granted) || g.granted < 0 || Math.round(g.granted * 100) / 100 !== g.granted || g.granted > l.requested) return 'grantInvalid';
    if (g.estimate !== undefined && !isCost(g.estimate)) return 'estimateInvalid';
    if (g.granted > 0 && (g.estimate ?? l.estimate) === undefined) return 'priceRequired';
    if (g.granted > 0) any = true;
  }
  return any ? null : 'nothingGranted';
}
export const withGrants = (lines: readonly SupplyLine[], grants: Grants): SupplyLine[] =>
  lines.map((l) => { const est = grants[l.itemId]!.estimate ?? l.estimate; return { ...l, granted: grants[l.itemId]!.granted, ...(est !== undefined ? { estimate: est } : {}) }; });

/** Total des quantités DEMANDÉES au prix unitaire ; `complete` seulement si chaque ligne a un prix. */
export function requestedTotal(lines: readonly SupplyLine[]): { amount: number; complete: boolean } {
  return { amount: lines.reduce((s, l) => s + Math.round(l.requested * (l.estimate ?? 0)), 0), complete: lines.length > 0 && lines.every((l) => l.estimate !== undefined) };
}

/** Montant estimé des quantités accordées ; `complete` seulement si chaque ligne accordée a un prix estimé. */
export function estimatedTotal(lines: readonly SupplyLine[]): { amount: number; complete: boolean } {
  const granted = lines.filter((l) => (l.granted ?? 0) > 0);
  return { amount: granted.reduce((s, l) => s + Math.round((l.granted ?? 0) * (l.estimate ?? 0)), 0), complete: granted.length > 0 && granted.every((l) => l.estimate !== undefined) };
}

/** Montant autorisé : celui saisi, sinon le total estimé s'il est complet. Entier strictement positif. */
export function authorizedAmount(req: Pick<SupplyRequest, 'lines'>, entered: number | undefined): { amount: number } | { problem: SupplyProblem } {
  const est = estimatedTotal(req.lines);
  const amount = entered ?? (est.complete ? est.amount : undefined);
  if (amount === undefined) return { problem: 'amountRequired' };
  return Number.isInteger(amount) && amount > 0 ? { amount } : { problem: 'amountInvalid' };
}

/** Réception : seules les lignes accordées, jamais plus que la quantité accordée, un prix par ligne (0 = don), total au plus égal au montant autorisé. */
export function validateSupplyReception(req: Pick<SupplyRequest, 'lines' | 'approved'>, lotNumber: string, lines: readonly { itemId: string; quantity: number; unitCost?: number | undefined }[]): SupplyProblem | null {
  if (lotNumber.trim() === '') return 'lotRequired';
  if (lines.length === 0) return 'nothingReceived';
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) return 'duplicateLine';
  let total = 0;
  for (const l of lines) {
    const asked = req.lines.find((x) => x.itemId === l.itemId && (x.granted ?? 0) > 0);
    if (!asked) return 'itemUnknown';
    if (!isQty(l.quantity)) return 'quantityInvalid';
    if (l.quantity > (asked.granted ?? 0)) return 'overGranted';
    if (l.unitCost === undefined) return 'costRequired';
    if (!isCost(l.unitCost)) return 'costRequired';
    total += Math.round(l.unitCost * l.quantity);
  }
  if (req.approved && total > req.approved.authorized) return 'overAuthorized';
  return null;
}
export const receivedTotal = (lines: readonly { quantity: number; unitCost: number }[]): number => lines.reduce((s, l) => s + Math.round(l.unitCost * l.quantity), 0);

/**
 * Annulation : seulement par le demandeur, et tant qu'aucun supérieur n'a agi (avant la validation du service, ou si le demandeur
 * est lui-même le responsable qui a validé d'office). Ensuite, seul un refus par un supérieur est possible. Le serveur applique la même règle.
 */
export function canCancel(req: SupplyRequest, userId: string | undefined, connected: boolean): boolean {
  const mine = !connected || (userId !== undefined && userId !== '' && req.created.byId === userId);
  if (!mine) return false;
  if (req.status === 'submitted') return true;
  return req.status === 'validated' && !!req.validated && req.validated.byId === req.created.byId;
}
