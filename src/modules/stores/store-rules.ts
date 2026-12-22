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
  /** Responsable (nom). Quand il vient du personnel, `chiefId` le désigne et il est membre du magasin avec tous les droits. */
  chiefName?: string;
  chiefId?: string;
  /** Service de la structure (CERO ID CORE) à qui appartient ce magasin : sert aux rapports par service. */
  unitId?: string;
  /** Magasin créé par le système (la pharmacie) : ni renommé ni désactivé. */
  system?: boolean;
}

export interface StoreLot {
  id: string; storeId: string; itemId: string; lotNumber: string; expiresAt: string | null; quantity: number;
  /** Prix de revient par unité de base (unités mineures de la devise de l'établissement, peut être fractionnaire) : moyenne pondérée des entrées. Absent = inconnu. */
  unitCost?: number;
}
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
  /** Valeur au prix de revient (entier, unités mineures), même signe que `delta`. Absent = prix de revient inconnu. */
  value?: number;
  /** Fournisseur d'une entrée (achat ou don). */
  supplierId?: string;
  supplierName?: string;
}

export const ISSUE_REASONS = ['consumption', 'expired', 'damaged', 'lost', 'return', 'other'] as const;
export type IssueReason = (typeof ISSUE_REASONS)[number];

export type StoreProblem =
  | 'nameRequired' | 'codeRequired' | 'codeTaken' | 'nameTaken' | 'systemLocked'
  | 'quantityInvalid' | 'lotRequired' | 'expiryInvalid' | 'expiredLot' | 'insufficient' | 'reasonRequired' | 'itemUnknown' | 'storeUnknown' | 'storeInactive' | 'lotNotFound'
  | 'sameStore' | 'noLines' | 'duplicateLine' | 'badStatus' | 'selfValidation' | 'shortReasonRequired' | 'overReceived'
  | 'notAllCounted' | 'differenceReasonRequired' | 'inventoryOpen' | 'negativeResult' | 'pharmacyOwn' | 'lotConflict' | 'storeNotEmpty' | 'storeBusy' | 'notAllowed' | 'noStoreRight' | 'unitUnknown' | 'fefoConfirm' | 'rightsRequired' | 'staffUnknown' | 'chiefLocked' | 'memberNotFound' | 'unknownRight' | 'itemNotForPharmacy' | 'notFound' | 'costInvalid' | 'supplierUnknown' | 'supplierNameRequired' | 'supplierNameTaken' | 'orgUnitUnknown' | 'alarmInvalid' | 'maxInvalid' | 'maxBelowAlarm'
  | 'motifNameRequired' | 'motifNameTaken' | 'ceilingInvalid' | 'motifUnknown' | 'motifInactive' | 'beneficiaryRequired' | 'ceilingExceeded' | 'ceilingNeedsCost' | 'motifRequired';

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

/* ───────────── Prix de revient et fournisseurs ───────────── */
/** Valeur d'une quantité au prix de revient (entier). Prix inconnu : undefined, jamais zéro. */
export const valueOf = (quantity: number, unitCost: number | undefined): number | undefined => (unitCost === undefined ? undefined : Math.round(quantity * unitCost));

/** Nouveau prix de revient d'un lot après une entrée valorisée : moyenne pondérée. Ancien prix inconnu : le nouveau s'applique à tout le lot. */
export function blendCost(oldQuantity: number, oldCost: number | undefined, inQuantity: number, inValue: number): number {
  const total = oldQuantity + inQuantity;
  if (total <= 0) return 0;
  const oldValue = oldCost === undefined ? (inValue / inQuantity) * oldQuantity : oldCost * oldQuantity;
  return (oldValue + inValue) / total;
}

/** Fournisseur : en mode connecté ce sont ceux d'UZISHA (jamais dupliqués) ; la démo en tient une courte liste locale. */
export interface Supplier { id: string; name: string; phone?: string; note?: string; active: boolean }

export function validateSupplier(existing: readonly Supplier[], draft: { id?: string; name: string }): StoreProblem | null {
  if (draft.name.trim() === '') return 'supplierNameRequired';
  if (existing.some((s) => s.id !== draft.id && norm(s.name) === norm(draft.name))) return 'supplierNameTaken';
  return null;
}

/** Prix saisi pour une entrée (unités mineures par unité saisie) : entier positif ou nul (un don coûte 0). */
export const isCost = (n: number): boolean => Number.isFinite(n) && n >= 0 && Number.isInteger(n);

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
export interface SentLot { lotId: string; lotNumber: string; expiresAt: string | null; quantity: number; /** Prix de revient du lot au départ : il suit la marchandise. */ unitCost?: number }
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

/* ───────────── Membres d'un magasin et droits ───────────── */
/**
 * Droits d'un membre dans UN magasin. « all » = tous (y compris gérer les membres du magasin).
 * receive : entrées · issue : retraits · transfer : demander des transferts · validateTransfer : valider/refuser les transferts sortant du magasin
 * receiveTransfer : réceptionner les transferts arrivant au magasin · count : ouvrir, compter, soumettre les inventaires · validateCount : valider les inventaires.
 */
export const STORE_RIGHTS = ['receive', 'issue', 'transfer', 'validateTransfer', 'receiveTransfer', 'count', 'validateCount'] as const;
export type StoreRight = (typeof STORE_RIGHTS)[number];
export type StoreGrant = StoreRight | 'all';
export const STORE_GRANTS: readonly StoreGrant[] = ['all', ...STORE_RIGHTS];

export interface StoreMember {
  id: string;
  storeId: string;
  /** Identifiant du membre dans l'annuaire du personnel. */
  staffId: string;
  name: string;
  /** Rôle du membre (annuaire) : en mode local, il relie le membre à l'utilisateur connecté de ce rôle. */
  role: string;
  rights: StoreGrant[];
  /** Responsable du magasin : membre automatique, avec tous les droits ; change via la fiche du magasin. */
  chief?: boolean;
}

/** Droits normalisés : « all » seul s'il est présent, sinon sans doublon dans l'ordre standard ; null si un droit est inconnu. */
export function normalizeRights(input: readonly string[]): StoreGrant[] | null {
  if (input.some((r) => !(STORE_GRANTS as readonly string[]).includes(r))) return null;
  if (input.includes('all')) return ['all'];
  return STORE_RIGHTS.filter((r) => input.includes(r));
}

/** Ce membre est-il l'utilisateur connecté ? (même identifiant, ou même rôle : en local, l'annuaire n'a pas de compte de connexion). */
export const memberMatches = (m: Pick<StoreMember, 'staffId' | 'role'>, user: { id: string; role: string }): boolean => m.staffId === user.id || m.role === user.role;

/** Droits effectifs de l'utilisateur dans un magasin. `manager` (droit de gérer les magasins) a tous les droits partout. */
export function effectiveRights(members: readonly StoreMember[], storeId: string, user: { id: string; role: string }, manager: boolean): { member: boolean; all: boolean; rights: StoreRight[] } {
  if (manager) return { member: true, all: true, rights: [...STORE_RIGHTS] };
  const mine = members.filter((m) => m.storeId === storeId && memberMatches(m, user));
  if (mine.length === 0) return { member: false, all: false, rights: [] };
  const all = mine.some((m) => m.rights.includes('all'));
  return { member: true, all, rights: all ? [...STORE_RIGHTS] : STORE_RIGHTS.filter((r) => mine.some((m) => m.rights.includes(r))) };
}

/* ───────────── Unités de mesure ───────────── */
/** Unité de saisie d'un article : `factor` = nombre d'unités de base (la plus petite) qu'elle contient. La base a le facteur 1. */
export interface ItemUnit { label: string; factor: number }

/** Quantité saisie dans une unité → quantité en unité de base (2 décimales au plus). */
export const toBase = (quantity: number, factor: number): number => Math.round(quantity * factor * 100) / 100;

/** « 12 boîtes + 5 comprimés » : la quantité de base décomposée dans les unités de l'article ; une seule unité : « 5 comprimé ». */
export function formatUnits(quantity: number, units: readonly ItemUnit[]): string {
  const sorted = [...units].sort((a, b) => b.factor - a.factor);
  if (sorted.length <= 1) return `${quantity}${sorted[0]?.label ? ` ${sorted[0].label}` : ''}`;
  let rest = Math.round(quantity * 100);
  const parts: string[] = [];
  for (const u of sorted) {
    if (u.factor === 1) { if (rest > 0) parts.push(`${rest / 100} ${u.label}`.trim()); rest = 0; break; }
    const n = Math.floor(rest / (u.factor * 100));
    if (n > 0) { parts.push(`${n} ${u.label}`.trim()); rest -= n * u.factor * 100; }
  }
  return parts.length > 0 ? parts.join(' + ') : `0 ${sorted[sorted.length - 1]!.label}`.trim();
}

/* ───────────── Seuils et emplacement d'un article dans un magasin ───────────── */
/** Réglages de la fiche de stock : stock d'alarme, stock maximum (unité de base) et emplacement, propres à chaque couple magasin / article. */
export interface StockSetting { id: string; storeId: string; itemId: string; alarm?: number; max?: number; location?: string }
export const settingId = (storeId: string, itemId: string): string => `${storeId}:${itemId}`;
const isLevel = (n: number): boolean => Number.isFinite(n) && n >= 0 && Math.round(n * 100) / 100 === n;
/** Seuils valides : positifs ou nuls, 2 décimales au plus, maximum au moins égal à l'alarme. */
export function validateSetting(input: { alarm?: number | undefined; max?: number | undefined }): StoreProblem | null {
  if (input.alarm !== undefined && !isLevel(input.alarm)) return 'alarmInvalid';
  if (input.max !== undefined && !isLevel(input.max)) return 'maxInvalid';
  if (input.alarm !== undefined && input.max !== undefined && input.max < input.alarm) return 'maxBelowAlarm';
  return null;
}
/** Niveau du stock par rapport aux seuils : « low » à l'alarme ou en dessous, « over » au-delà du maximum. */
export function stockLevel(total: number, setting: Pick<StockSetting, 'alarm' | 'max'> | undefined): 'low' | 'over' | 'ok' {
  if (setting?.alarm !== undefined && total <= setting.alarm) return 'low';
  if (setting?.max !== undefined && total > setting.max) return 'over';
  return 'ok';
}

/* ───────────── Consommation interne (soins sans prescription, usage des services, personnel) ───────────── */
/** Nature d'un motif de consommation : elle décide qui est le bénéficiaire (un patient, un service, un agent) ou personne (autre). */
export const MOTIF_KINDS = ['patient', 'service', 'staff', 'other'] as const;
export type MotifKind = (typeof MOTIF_KINDS)[number];
export const CEILING_PERIODS = ['day', 'week', 'month'] as const;
export type CeilingPeriod = (typeof CEILING_PERIODS)[number];
/** Motif configurable par l'établissement. Plafond facultatif : valeur maximale (prix de revient, unités mineures) par bénéficiaire et par période. */
export interface ConsumptionMotif { id: string; name: string; kind: MotifKind; ceiling?: { amount: number; period: CeilingPeriod }; active: boolean }
export interface Consumption {
  id: string; at: string; /** Jour local (AAAA-MM-JJ). */ day: string; by: string;
  storeId: string; storeName: string; itemId: string; itemLabel: string; lotNumber: string;
  /** Quantité en unité de base. */ quantity: number; unit: string;
  /** Valeur au prix de revient ; absente si le prix est inconnu. */ value?: number;
  motifId: string; motifName: string; kind: MotifKind;
  patientId?: string; patientName?: string; staffId?: string; staffName?: string; unitId?: string; note?: string;
}

/** Motif valide : nom obligatoire et unique, plafond (si donné) strictement positif. */
export function validateMotif(existing: readonly ConsumptionMotif[], draft: { id?: string; name: string; ceilingAmount?: number | undefined }): StoreProblem | null {
  if (draft.name.trim() === '') return 'motifNameRequired';
  if (existing.some((m) => m.id !== draft.id && norm(m.name) === norm(draft.name))) return 'motifNameTaken';
  if (draft.ceilingAmount !== undefined && !(Number.isInteger(draft.ceilingAmount) && draft.ceilingAmount > 0)) return 'ceilingInvalid';
  return null;
}

/** Premier jour de la période qui contient `day` (AAAA-MM-JJ) : le jour même, le lundi de la semaine, le 1er du mois. */
export function periodStart(day: string, period: CeilingPeriod): string {
  if (period === 'day') return day;
  if (period === 'month') return `${day.slice(0, 8)}01`;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * Plafond d'un agent : valeur déjà consommée dans la période (même motif), puis verdict pour une nouvelle sortie.
 * « needsCost » : un plafond en valeur ne peut pas être vérifié sans prix de revient.
 */
export function ceilingVerdict(motif: ConsumptionMotif, history: readonly Pick<Consumption, 'day' | 'value' | 'staffId' | 'motifId'>[], staffId: string, today: string, addValue: number | undefined): { state: 'none' | 'ok' | 'needsCost' | 'exceeded'; used: number; remaining: number } {
  if (!motif.ceiling) return { state: 'none', used: 0, remaining: 0 };
  const since = periodStart(today, motif.ceiling.period);
  const used = history.filter((c) => c.motifId === motif.id && c.staffId === staffId && c.day >= since && c.day <= today).reduce((s, c) => s + (c.value ?? 0), 0);
  const remaining = Math.max(0, motif.ceiling.amount - used);
  if (addValue === undefined) return { state: 'needsCost', used, remaining };
  return { state: used + addValue > motif.ceiling.amount ? 'exceeded' : 'ok', used, remaining };
}
