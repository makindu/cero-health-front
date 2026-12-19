/**
 * Gestion des magasins (règles pures, sans stockage ni interface).
 * Un magasin tient son stock par LOT (numéro, péremption, quantité en unité de base). Chaque variation est un mouvement tracé :
 * entrée, sortie, correction, transfert (sortie + entrée), inventaire. Le stock ne peut jamais devenir négatif.
 * La pharmacie est un magasin particulier : son stock reste celui du module Pharmacie (voir store-service).
 */
export type StoreKind = 'pharmacy' | 'store';
export interface Store {
  id: string;
  code: string;
  name: string;
  kind: StoreKind;
  description: string;
  active: boolean;
  /** Responsable (nom), à titre d'information. */
  chiefName?: string;
  /** Magasin créé par le système (la pharmacie) : ni renommé ni désactivé. */
  system?: boolean;
}

export interface StoreLot { id: string; storeId: string; itemId: string; lotNumber: string; expiresAt: string | null; quantity: number }
export type MoveKind = 'receive' | 'issue' | 'adjust' | 'transferOut' | 'transferIn' | 'inventory';
export interface StoreMovement {
  id: string;
  at: string;
  by: string;
  storeId: string;
  itemId: string;
  lotId: string;
  lotNumber: string;
  /** Positif = entrée, négatif = sortie. */
  delta: number;
  kind: MoveKind;
  ref?: string;
  reason?: string;
}

export const ISSUE_REASONS = ['consumption', 'expired', 'damaged', 'lost', 'return', 'other'] as const;
export type IssueReason = (typeof ISSUE_REASONS)[number];

export type StoreProblem =
  | 'nameRequired' | 'codeRequired' | 'codeTaken' | 'nameTaken' | 'systemLocked'
  | 'quantityInvalid' | 'lotRequired' | 'expiryInvalid' | 'expiredLot' | 'insufficient' | 'reasonRequired' | 'itemUnknown' | 'storeUnknown' | 'storeInactive' | 'lotNotFound'
  | 'sameStore' | 'noLines' | 'duplicateLine' | 'badStatus' | 'selfValidation' | 'shortReasonRequired' | 'overReceived'
  | 'notAllCounted' | 'differenceReasonRequired' | 'inventoryOpen' | 'negativeResult' | 'pharmacyOwn' | 'lotConflict' | 'storeNotEmpty' | 'storeBusy' | 'notAllowed' | 'itemNotForPharmacy' | 'notFound';

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const isQty = (n: number): boolean => Number.isFinite(n) && n > 0 && Math.round(n * 100) / 100 === n;
const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);
export const sameLot = (a: { lotNumber: string; expiresAt: string | null }, b: { lotNumber: string; expiresAt: string | null }): boolean => norm(a.lotNumber) === norm(b.lotNumber) && a.expiresAt === b.expiresAt;

export function validateStore(existing: readonly Store[], draft: { id?: string; code: string; name: string }): StoreProblem | null {
  if (draft.name.trim() === '') return 'nameRequired';
  if (draft.code.trim() === '') return 'codeRequired';
  if (existing.some((s) => s.id !== draft.id && norm(s.code) === norm(draft.code))) return 'codeTaken';
  if (existing.some((s) => s.id !== draft.id && norm(s.name) === norm(draft.name))) return 'nameTaken';
  return null;
}

export function validateReceipt(input: { quantity: number; lotNumber: string; expiresAt: string | null }, today: string): StoreProblem | null {
  if (!isQty(input.quantity)) return 'quantityInvalid';
  if (input.lotNumber.trim() === '') return 'lotRequired';
  if (input.expiresAt !== null && !isDay(input.expiresAt)) return 'expiryInvalid';
  if (input.expiresAt !== null && input.expiresAt < today) return 'expiredLot';
  return null;
}

/** Sortie manuelle d'un lot : quantité positive, disponible suffisant, motif choisi (et précisé pour « autre »). */
export function validateIssue(lot: StoreLot | undefined, input: { quantity: number; reason: string; detail?: string }): StoreProblem | null {
  if (!lot) return 'lotNotFound';
  if (!isQty(input.quantity)) return 'quantityInvalid';
  if (input.quantity > lot.quantity) return 'insufficient';
  if (!(ISSUE_REASONS as readonly string[]).includes(input.reason)) return 'reasonRequired';
  if (input.reason === 'other' && (input.detail ?? '').trim() === '') return 'reasonRequired';
  return null;
}

export const usableQuantity = (lots: readonly StoreLot[], today: string): number => lots.filter((l) => l.expiresAt === null || l.expiresAt >= today).reduce((s, l) => s + l.quantity, 0);

/** Prélèvement « premier périmé, premier sorti » (FEFO) sur les lots non périmés ; null si le disponible est insuffisant. */
export function allocateFefo(lots: readonly StoreLot[], quantity: number, today: string): { lotId: string; lotNumber: string; expiresAt: string | null; quantity: number }[] | null {
  const usable = lots.filter((l) => l.quantity > 0 && (l.expiresAt === null || l.expiresAt >= today))
    .sort((a, b) => (a.expiresAt ?? '9999-12-31').localeCompare(b.expiresAt ?? '9999-12-31') || a.lotNumber.localeCompare(b.lotNumber));
  let left = Math.round(quantity * 100);
  const out: { lotId: string; lotNumber: string; expiresAt: string | null; quantity: number }[] = [];
  for (const l of usable) {
    if (left <= 0) break;
    const take = Math.min(left, Math.round(l.quantity * 100));
    out.push({ lotId: l.id, lotNumber: l.lotNumber, expiresAt: l.expiresAt, quantity: take / 100 });
    left -= take;
  }
  return left > 0 ? null : out;
}

/* ───────────── Transferts ───────────── */
export type TransferStatus = 'pending' | 'inTransit' | 'received' | 'rejected' | 'cancelled';
export interface SentLot { lotId: string; lotNumber: string; expiresAt: string | null; quantity: number }
export interface TransferLine {
  itemId: string;
  label: string;
  requested: number;
  /** Renseigné à la validation (lots réellement prélevés dans le magasin d'origine). */
  sent?: SentLot[];
  /** Renseigné à la réception. */
  received?: number;
  shortReason?: string;
}
export interface Transfer {
  id: string;
  number: string;
  fromId: string;
  toId: string;
  status: TransferStatus;
  createdAt: string;
  createdBy: string;
  createdById: string;
  note: string;
  lines: TransferLine[];
  validation?: { at: string; by: string; byId: string; note?: string };
  rejection?: { at: string; by: string; reason: string };
  cancellation?: { at: string; by: string; reason: string };
  reception?: { at: string; by: string; note?: string };
}

export const sentTotal = (l: TransferLine): number => Math.round((l.sent ?? []).reduce((s, x) => s + x.quantity * 100, 0)) / 100;

export function validateTransferDraft(input: { fromId: string; toId: string; lines: readonly { itemId: string; quantity: number }[] }): StoreProblem | null {
  if (input.fromId === '' || input.toId === '') return 'storeUnknown';
  if (input.fromId === input.toId) return 'sameStore';
  if (input.lines.length === 0) return 'noLines';
  if (new Set(input.lines.map((l) => l.itemId)).size !== input.lines.length) return 'duplicateLine';
  if (input.lines.some((l) => !isQty(l.quantity))) return 'quantityInvalid';
  return null;
}

/** Validation par le magasin d'origine : la personne qui a demandé ne valide pas sa propre demande (sauf gestionnaire). */
export function validateApproval(t: Transfer, actorId: string, canManage: boolean): StoreProblem | null {
  if (t.status !== 'pending') return 'badStatus';
  if (t.createdById === actorId && !canManage) return 'selfValidation';
  return null;
}

/** Réception : quantités ≤ envoyées ; tout manque est expliqué. */
export function validateReception(t: Transfer, received: Readonly<Record<string, { quantity: number; reason?: string }>>): StoreProblem | null {
  if (t.status !== 'inTransit') return 'badStatus';
  for (const line of t.lines) {
    const r = received[line.itemId];
    const sent = sentTotal(line);
    const q = r?.quantity;
    if (q === undefined || !Number.isFinite(q) || q < 0 || Math.round(q * 100) / 100 !== q) return 'quantityInvalid';
    if (q > sent) return 'overReceived';
    if (q < sent && (r?.reason ?? '').trim() === '') return 'shortReasonRequired';
  }
  return null;
}

/* ───────────── Inventaires ───────────── */
export type InventoryStatus = 'counting' | 'submitted' | 'validated' | 'cancelled';
export interface InventoryLine {
  /** Lot existant, ou « new:n » pour un lot trouvé au comptage et absent du système. */
  lotId: string;
  itemId: string;
  label: string;
  lotNumber: string;
  expiresAt: string | null;
  /** Quantité du système au moment de l'ouverture de l'inventaire. */
  expected: number;
  counted: number | null;
  reason?: string;
}
export interface Inventory {
  id: string;
  number: string;
  storeId: string;
  status: InventoryStatus;
  openedAt: string;
  openedBy: string;
  openedById: string;
  note: string;
  lines: InventoryLine[];
  submitted?: { at: string; by: string; byId: string };
  validation?: { at: string; by: string };
  cancellation?: { at: string; by: string; reason: string };
}

export const difference = (l: InventoryLine): number => (l.counted === null ? 0 : Math.round((l.counted - l.expected) * 100) / 100);

export function validateSubmit(inv: Inventory): StoreProblem | null {
  if (inv.status !== 'counting') return 'badStatus';
  if (inv.lines.length === 0) return 'noLines';
  if (inv.lines.some((l) => l.counted === null || !Number.isFinite(l.counted) || l.counted < 0)) return 'notAllCounted';
  if (inv.lines.some((l) => difference(l) !== 0 && (l.reason ?? '').trim() === '')) return 'differenceReasonRequired';
  return null;
}

export function validateInventoryApproval(inv: Inventory, actorId: string, canManage: boolean): StoreProblem | null {
  if (inv.status !== 'submitted') return 'badStatus';
  if (inv.submitted?.byId === actorId && !canManage) return 'selfValidation';
  return null;
}

/** Résultat net de l'inventaire par ligne : écart trouvé au comptage, appliqué au stock actuel ; refusé si le stock devenait négatif. */
export function inventoryEffects(inv: Inventory, current: ReadonlyMap<string, number>): { line: InventoryLine; delta: number }[] | StoreProblem {
  const out: { line: InventoryLine; delta: number }[] = [];
  for (const line of inv.lines) {
    const delta = difference(line);
    if (delta === 0) continue;
    const now = line.lotId.startsWith('new:') ? 0 : current.get(line.lotId);
    if (now === undefined) return 'lotNotFound';
    if (Math.round((now + delta) * 100) < 0) return 'negativeResult';
    out.push({ line, delta });
  }
  return out;
}

/* ───────────── Fiche de stock ───────────── */
export interface CardRow { movement: StoreMovement; /** Stock avant le mouvement. */ before: number; /** Stock après le mouvement. */ balance: number }
/** Fiche de stock d'un article : mouvements dans l'ordre du temps avec le solde après chaque ligne. */
export function stockCard(movements: readonly StoreMovement[], itemId: string): { rows: CardRow[]; entries: number; exits: number; balance: number } {
  const mine = movements.filter((m) => m.itemId === itemId).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  let balance = 0, entries = 0, exits = 0;
  const rows = mine.map((movement) => {
    const before = balance;
    balance = Math.round((balance + movement.delta) * 100) / 100;
    if (movement.delta > 0) entries = Math.round((entries + movement.delta) * 100) / 100; else exits = Math.round((exits - movement.delta) * 100) / 100;
    return { movement, before, balance };
  });
  return { rows, entries, exits, balance };
}

export function nextNumber(prefix: string, existing: readonly { number: string }[], year: number): string {
  const head = `${prefix}-${year}-`;
  const last = existing.filter((x) => x.number.startsWith(head)).map((x) => Number(x.number.slice(head.length))).filter(Number.isFinite).reduce((m, n) => Math.max(m, n), 0);
  return `${head}${String(last + 1).padStart(4, '0')}`;
}
