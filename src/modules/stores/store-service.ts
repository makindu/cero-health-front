import { assertPermission, getLocalSession } from '@/core/local/session';
import { defineCollection, runUnit, type Unit } from '@/core/local/unit-of-work';
import { earlierLots, expiryState, type ExpiryState } from '../_shared/expiry';
import { hasPermission, PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import type { CatalogItem } from '@/core/pricing/types';
import { staffRepo } from '../administration/data';
import { catalogRef } from '../finance/collections';
import { holdsStock } from '../pharmacy/packaging';
import { orgSource } from '../structure/org-service';
import { suppliersRef } from './suppliers-ref';
import { lotsRef as pharmacyLotsRef, movementsRef as pharmacyMovementsRef } from '../pharmacy/collections';
import {
  allocateFefo, blendCost, ceilingVerdict, difference, inventoryEffects, isCost, isQty, nextNumber, sameLot, sentTotal, stockCard, usableQuantity, validateApproval, validateInventoryApproval, validateIssue, validateReception,
  validateMotif, validateReceipt, validateSetting, validateStore, validateSubmit, validateSupplier, validateTransferDraft, effectiveRights, normalizeRights, settingId, toBase, valueOf,
  type ConsumptionMotif, type Consumption, type MotifKind, type CeilingPeriod, type ItemUnit, type StoreMember, type StoreRight, type Inventory, type InventoryLine, type MoveKind, type Store, type StockSetting, type StoreLot, type StoreMovement, type StoreProblem, type Supplier, type Transfer,
} from './store-rules';

/** Identifiant fixe du magasin « Pharmacie » : son stock est celui du module Pharmacie (mêmes lots, mêmes mouvements). */
export const PHARMACY_STORE_ID = 'store-pharmacy';
export const STORE_COLLECTIONS = {
  stores: 'health-stores-local', members: 'health-store-members-local', lots: 'health-store-lots-local', movements: 'health-store-movements-local', transfers: 'health-store-transfers-local', inventories: 'health-store-inventories-local',
} as const;

const PHARMACY_STORE: Store = { id: PHARMACY_STORE_ID, code: 'PHARM', name: 'Pharmacie', kind: 'pharmacy', description: '', active: true, system: true };
export const storesRef = defineCollection<Store>(STORE_COLLECTIONS.stores, [PHARMACY_STORE]);
export const storeMembersRef = defineCollection<StoreMember>(STORE_COLLECTIONS.members);
export const storeLotsRef = defineCollection<StoreLot>(STORE_COLLECTIONS.lots);
export const storeMovementsRef = defineCollection<StoreMovement>(STORE_COLLECTIONS.movements);
export const transfersRef = defineCollection<Transfer>(STORE_COLLECTIONS.transfers);
export const inventoriesRef = defineCollection<Inventory>(STORE_COLLECTIONS.inventories);
export const stockSettingsRef = defineCollection<StockSetting>('health-stock-settings-local');
const DEFAULT_MOTIFS: ConsumptionMotif[] = [
  { id: 'motif-care', name: 'Soin sans prescription', kind: 'patient', active: true },
  { id: 'motif-service', name: 'Usage du service', kind: 'service', active: true },
  { id: 'motif-staff', name: 'Personnel', kind: 'staff', active: true },
  { id: 'motif-other', name: 'Autre usage interne', kind: 'other', active: true },
];
export const consumptionMotifsRef = defineCollection<ConsumptionMotif>('health-consumption-motifs-local', DEFAULT_MOTIFS);
export const consumptionsRef = defineCollection<Consumption>('health-consumptions-local');
export { suppliersRef };

const P = PERMISSIONS.stores;
const refuse = (code: StoreProblem | string, params: Record<string, string | number> = {}): never => { throw new BusinessRuleError(`stores.${code}`, params, 'validation'); };
const conflict = (code: string): never => { throw new BusinessRuleError(`stores.${code}`, {}, 'conflict'); };
const r2 = (n: number): number => Math.round(n * 100) / 100;
const dayOf = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const canManage = (): boolean => hasPermission(getLocalSession().user.permissions, P.manage);
const newId = (p: string): string => `${p}-${globalThis.crypto.randomUUID().slice(0, 10)}`;

export interface ItemChoice { id: string; label: string; code: string; unit: string; category: string; units: ItemUnit[] }
export interface MovementRow extends StoreMovement { before: number; after: number }
export interface StockRow { itemId: string; label: string; code: string; unit: string; units: ItemUnit[]; total: number; usable: number; lots: StoreLot[]; /** Valeur du stock au prix de revient ; absent si aucun lot n'a de prix. */ value?: number; /** Réglages de la fiche de stock dans ce magasin. */ alarm?: number; max?: number; location?: string }
export interface StoreOverview {
  store: Store;
  references: number;
  lots: number;
  /** Mes droits dans ce magasin (gestionnaire des magasins : tous). */
  rights: StoreRight[];
  /** Je suis affecté à ce magasin (ou gestionnaire) : je peux le consulter. */
  member: boolean;
  /** Je peux gérer ses membres (gestionnaire, ou droit « tout » dans ce magasin). */
  admin: boolean;
  members: number;
}
/** Ce qui demande l'attention de l'utilisateur dans ses magasins : lots à surveiller et tâches en attente selon ses droits. */
export interface WatchedLot { storeId: string; storeName: string; itemId: string; label: string; lotNumber: string; quantity: number; unit: string; expiresAt: string; state: Exclude<ExpiryState, 'none' | 'ok'> }
export interface StoresWatch {
  expiry: { expired: number; today: number; soon: number; lots: WatchedLot[] };
  todo: { toApprove: number; toReceive: number; toValidateCount: number };
}
export interface StaffChoice { id: string; name: string; role: string; specialty?: string }

async function storeOf(u: Unit, id: string, mustBeActive = false): Promise<Store> {
  const s = await u.get(storesRef, id);
  if (!s) return refuse('storeUnknown');
  if (mustBeActive && !s.active) return refuse('storeInactive');
  return s;
}

/** Utilisateur connecté (mode local) tel que les droits de magasin le reconnaissent. */
const me = (): { id: string; role: string } => { const { user } = getLocalSession(); return { id: user.id, role: user.role }; };

/**
 * Droits de l'utilisateur connecté dans un magasin. Toute opération sur un magasin passe par ici : l'écran masque les boutons,
 * mais c'est ce contrôle qui refuse réellement l'opération sans le droit.
 */
/** Membres en vigueur : un membre retiré garde sa trace (pas de suppression en local) avec une liste de droits vide. */
const liveMembers = async (u: Unit): Promise<StoreMember[]> => (await u.list(storeMembersRef)).filter((m) => m.rights.length > 0);

/** Le magasin est-il visible pour l'utilisateur connecté (gestionnaire, ou membre) ? */
const seen = (members: readonly StoreMember[], storeId: string): boolean => effectiveRights(members, storeId, me(), canManage()).member;

async function rightsIn(u: Unit, storeId: string) {
  return effectiveRights(await liveMembers(u), storeId, me(), canManage());
}
async function requireRight(u: Unit, storeId: string, right: StoreRight): Promise<void> {
  const r = await rightsIn(u, storeId);
  if (!r.member) return refuse('noStoreRight');
  if (!r.rights.includes(right)) return refuse('noStoreRight');
}
async function requireMember(u: Unit, storeId: string): Promise<void> {
  if (!(await rightsIn(u, storeId)).member) return refuse('noStoreRight');
}
async function requireStoreAdmin(u: Unit, storeId: string): Promise<void> {
  if (!(await rightsIn(u, storeId)).all) return refuse('noStoreRight');
}

/** Articles tenus en stock : produits du catalogue qui portent un stock (pas les unités dérivées), pharmacie et consommables. */
async function stockItems(u: Unit) {
  return (await u.list(catalogRef)).filter((c) => c.active && (c.category === 'pharmacy' || c.category === 'consumable') && holdsStock(c));
}
const unitOf = (c: { baseUnit?: string; unit?: string }): string => c.baseUnit ?? c.unit ?? '';

/** Unité choisie à la saisie (facteur absent = unité de base) ; undefined si elle n'appartient pas à l'article. */
const unitFor = (units: readonly ItemUnit[], factor: number | undefined): ItemUnit | undefined => units.find((x) => x.factor === (factor ?? 1));

/**
 * Unités dans lesquelles on peut saisir un article (conditionnement du catalogue) : la plus petite (base, facteur 1 : c'est elle qui est
 * comptée en stock), l'unité principale (la boîte…) et les unités dérivées (sachet…). Sans conditionnement : l'unité de base seule.
 */
function unitsOfItem(holder: CatalogItem, catalog: readonly CatalogItem[]): ItemUnit[] {
  const perPack = holder.stock?.perUnit ?? 1;
  const base: ItemUnit = { label: unitOf(holder), factor: 1 };
  if (perPack <= 1) return [base];
  const all: ItemUnit[] = [base, { label: holder.unit ?? '', factor: perPack }, ...catalog.filter((c) => c.id !== holder.id && c.stock?.itemId === holder.id).map((c) => ({ label: c.unit ?? c.label, factor: c.stock!.perUnit }))];
  const seen = new Set<number>();
  return all.filter((x) => (seen.has(x.factor) ? false : (seen.add(x.factor), true))).sort((a, b) => a.factor - b.factor);
}

async function lotsOf(u: Unit, storeId: string): Promise<StoreLot[]> {
  if (storeId === PHARMACY_STORE_ID) return (await u.list(pharmacyLotsRef)).map((l) => ({ ...l, storeId }));
  return (await u.list(storeLotsRef)).filter((l) => l.storeId === storeId);
}

async function movementsOf(u: Unit, storeId: string): Promise<StoreMovement[]> {
  if (storeId !== PHARMACY_STORE_ID) return (await u.list(storeMovementsRef)).filter((m) => m.storeId === storeId);
  const [moves, lots] = await Promise.all([u.list(pharmacyMovementsRef), u.list(pharmacyLotsRef)]);
  const number = new Map(lots.map((l) => [l.id, l.lotNumber]));
  return moves.map((m): StoreMovement => {
    const kind: MoveKind = m.ref?.startsWith('TR-') ? (m.delta > 0 ? 'transferIn' : 'transferOut') : m.ref?.startsWith('INV-') ? 'inventory' : m.kind === 'receive' || m.kind === 'dispenseCancel' ? 'receive' : m.kind === 'dispense' ? 'issue' : 'adjust';
    return { id: m.id, at: m.at, by: m.by, storeId, itemId: m.itemId, lotId: m.lotId, lotNumber: number.get(m.lotId) ?? '', delta: m.delta, kind, ...(m.ref ? { ref: m.ref } : {}), ...(m.reason ? { reason: m.reason } : {}), ...(m.value !== undefined ? { value: m.value } : {}), ...(m.supplierId ? { supplierId: m.supplierId } : {}), ...(m.supplierName ? { supplierName: m.supplierName } : {}) };
  });
}

/**
 * Applique une variation de stock à un lot d'un magasin (création du lot si besoin) et trace le mouvement.
 * Pharmacie : écrit dans les lots et mouvements du module Pharmacie (un seul stock). Jamais de stock négatif.
 */
async function applyDelta(
  u: Unit, storeId: string, spec: { itemId: string; lotId?: string; lotNumber: string; expiresAt: string | null }, delta: number, kind: MoveKind, ref: string, reason: string,
  extra: { /** Valeur de l'entrée (unités mineures) : achat ou don. */ value?: number; /** Prix de revient par unité de base d'une marchandise qui change de magasin. */ unitCost?: number; supplier?: { id: string; name: string } } = {},
): Promise<{ lotId: string; value?: number }> {
  const pharmacy = storeId === PHARMACY_STORE_ID;
  const lots = await lotsOf(u, storeId);
  const found = spec.lotId && !spec.lotId.startsWith('new:')
    ? lots.find((l) => l.id === spec.lotId)
    : lots.find((l) => l.itemId === spec.itemId && (pharmacy ? l.lotNumber.trim().toLowerCase() === spec.lotNumber.trim().toLowerCase() : sameLot(l, spec)));
  if (found && pharmacy && found.expiresAt !== spec.expiresAt && !spec.lotId) return refuse('lotConflict');
  if (!found && delta < 0) return refuse('lotNotFound');
  const base = found?.quantity ?? 0;
  const next = r2(base + delta);
  if (next < 0) return refuse('insufficient');
  // Valorisation : une entrée apporte sa valeur (achat, don, ou prix du lot d'origine) ; une correction positive vaut le prix moyen du lot ;
  // une sortie sort au prix moyen du lot. Prix inconnu = valeur absente (jamais un faux zéro).
  let inValue = extra.value;
  if (delta > 0 && inValue === undefined && extra.unitCost !== undefined) inValue = valueOf(delta, extra.unitCost);
  if (delta > 0 && inValue === undefined && (kind === 'inventory' || kind === 'adjust') && found?.unitCost !== undefined) inValue = valueOf(delta, found.unitCost);
  const nextCost = delta > 0 && inValue !== undefined ? blendCost(base, found?.unitCost, delta, inValue) : found?.unitCost;
  const outValue = delta < 0 && found?.unitCost !== undefined ? -(valueOf(-delta, found.unitCost) as number) : undefined;
  const value = delta > 0 ? inValue : outValue;
  const costPart = nextCost !== undefined ? { unitCost: nextCost } : {};
  const at = u.now.toISOString();
  const by = u.ctx.actor.name;
  let lotId = found?.id ?? '';
  if (found) {
    await u.update(pharmacy ? pharmacyLotsRef : storeLotsRef, found.id, (l) => ({ ...l, quantity: next, ...costPart }), { action: 'store:lot' });
  } else {
    lotId = newId('lot');
    if (pharmacy) await u.insert(pharmacyLotsRef, { id: lotId, itemId: spec.itemId, lotNumber: spec.lotNumber.trim(), expiresAt: spec.expiresAt, quantity: next, ...costPart }, { action: 'store:lot' });
    else await u.insert(storeLotsRef, { id: lotId, storeId, itemId: spec.itemId, lotNumber: spec.lotNumber.trim(), expiresAt: spec.expiresAt, quantity: next, ...costPart }, { action: 'store:lot' });
  }
  const lotNumber = found?.lotNumber ?? spec.lotNumber.trim();
  const valued = { ...(value !== undefined ? { value } : {}), ...(extra.supplier ? { supplierId: extra.supplier.id, supplierName: extra.supplier.name } : {}) };
  if (pharmacy) {
    await u.insert(pharmacyMovementsRef, { id: newId('mov'), at, by, itemId: spec.itemId, lotId, delta, kind: delta > 0 ? 'receive' : 'adjust', ref, reason, ...valued }, { action: 'store:movement' });
  } else {
    await u.insert(storeMovementsRef, { id: newId('smv'), at, by, storeId, itemId: spec.itemId, lotId, lotNumber, delta, kind, ref, reason, ...valued }, { action: 'store:movement' });
  }
  return { lotId, ...(value !== undefined ? { value } : {}) };
}

const reasonText = (reason: string, detail?: string): string => (detail && detail.trim() ? `${reason} : ${detail.trim()}` : reason);

/** Sort une quantité d'un lot : règles communes à la sortie manuelle et à la consommation interne (droit, unité, FEFO, valorisation). */
async function issueLot(u: Unit, input: { storeId: string; lotId: string; quantity: number; factor?: number | undefined; reason: string; detail?: string | undefined; label?: string | undefined; confirmEarlier?: boolean | undefined }): Promise<{ lot: StoreLot; base: number; value?: number }> {
  if (input.storeId === PHARMACY_STORE_ID) return refuse('pharmacyOwn');
  await storeOf(u, input.storeId, true);
  await requireRight(u, input.storeId, 'issue');
  const lot = (await lotsOf(u, input.storeId)).find((l) => l.id === input.lotId);
  const holder = lot ? (await stockItems(u)).find((c) => c.id === lot.itemId) : undefined;
  const unit = lot && holder ? unitFor(unitsOfItem(holder, await u.list(catalogRef)), input.factor) : { label: '', factor: 1 };
  if (!unit) return refuse('unitUnknown');
  const base = toBase(input.quantity, unit.factor);
  const problem = validateIssue(lot, { quantity: base, reason: input.reason, ...(input.detail !== undefined ? { detail: input.detail } : {}) });
  if (problem) return refuse(problem);
  const entered = unit.factor === 1 ? '' : `${input.quantity} ${unit.label} × ${unit.factor}`;
  // FEFO : retirer un lot alors qu'un autre, plus proche de la péremption, est en stock exige une confirmation explicite, tracée dans le mouvement.
  const earlier = earlierLots(await lotsOf(u, input.storeId), lot!, dayOf(u.now));
  if (earlier.length > 0 && !input.confirmEarlier) return refuse('fefoConfirm');
  const skipped = earlier.length > 0 ? `FEFO ignoré (lots plus proches : ${earlier.map((l) => l.lotNumber).join(', ')})` : '';
  const done = await applyDelta(u, input.storeId, { itemId: lot!.itemId, lotId: lot!.id, lotNumber: lot!.lotNumber, expiresAt: lot!.expiresAt }, -base, 'issue', '', [input.label ?? reasonText(input.reason, input.detail), entered, skipped].filter(Boolean).join(' — '));
  return { lot: lot!, base, ...(done.value !== undefined ? { value: Math.abs(done.value) } : {}) };
}

export interface ReceiveManyInput { storeId: string; lotNumber: string; reference?: string; note?: string; supplierId?: string; lines: { itemId: string; quantity: number; expiresAt: string | null; note?: string; factor?: number; /** Prix par unité saisie, en unités mineures (0 = don). */ unitCost?: number }[] }
/** Entrée groupée dans une transaction déjà ouverte : tout ou rien. Rend la valeur reçue et le nombre de lignes sans prix. */
async function receiveLines(u: Unit, input: ReceiveManyInput): Promise<{ total: number; unvalued: number }> {
  if (input.storeId === PHARMACY_STORE_ID) return refuse('pharmacyOwn');
  await storeOf(u, input.storeId, true);
  await requireRight(u, input.storeId, 'receive');
  if (input.lines.length === 0) return refuse('noLines');
  if (new Set(input.lines.map((l) => l.itemId)).size !== input.lines.length) return refuse('duplicateLine');
  const known = await stockItems(u);
  const catalog = await u.list(catalogRef);
  const supplier = input.supplierId ? await u.get(suppliersRef, input.supplierId) : undefined;
  if (input.supplierId && (!supplier || !supplier.active)) return refuse('supplierUnknown');
  const prepared: { line: (typeof input.lines)[number]; base: number; entered: string; value?: number }[] = [];
  for (const line of input.lines) {
    const item = known.find((c) => c.id === line.itemId);
    if (!item) return refuse('itemUnknown');
    const unit = unitFor(unitsOfItem(item, catalog), line.factor);
    if (!unit) return refuse('unitUnknown');
    const problem = validateReceipt({ ...line, lotNumber: input.lotNumber }, dayOf(u.now));
    if (problem) return refuse(problem);
    const base = toBase(line.quantity, unit.factor);
    if (!isQty(base)) return refuse('quantityInvalid');
    if (line.unitCost !== undefined && !isCost(line.unitCost)) return refuse('costInvalid');
    prepared.push({ line, base, entered: unit.factor === 1 ? '' : `${line.quantity} ${unit.label} × ${unit.factor}`, ...(line.unitCost !== undefined ? { value: Math.round(line.unitCost * line.quantity) } : {}) });
  }
  let total = 0;
  for (const { line, base, entered, value } of prepared) {
    total += value ?? 0;
    await applyDelta(u, input.storeId, { itemId: line.itemId, lotNumber: input.lotNumber, expiresAt: line.expiresAt }, base, 'receive', input.reference?.trim() ?? '', [input.note?.trim(), line.note?.trim(), entered].filter(Boolean).join(' — '), { ...(value !== undefined ? { value } : {}), ...(supplier ? { supplier: { id: supplier.id, name: supplier.name } } : {}) });
  }
  return { total, unvalued: prepared.filter((x) => x.value === undefined).length };
}

export const stores = {
  async list(): Promise<StoreOverview[]> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const [all, lots, pharmacyLots, members] = await Promise.all([u.list(storesRef), u.list(storeLotsRef), u.list(pharmacyLotsRef), liveMembers(u)]);
      const manager = canManage();
      return all.sort((a, b) => Number(Boolean(b.system)) - Number(Boolean(a.system)) || a.name.localeCompare(b.name)).map((store) => {
        const mine = store.id === PHARMACY_STORE_ID ? pharmacyLots.filter((l) => l.quantity > 0) : lots.filter((l) => l.storeId === store.id && l.quantity > 0);
        const r = effectiveRights(members, store.id, me(), manager);
        return { store, references: new Set(mine.map((l) => l.itemId)).size, lots: mine.length, rights: r.rights, member: r.member, admin: r.all, members: members.filter((m) => m.storeId === store.id).length };
      });
    });
  },

  /**
   * Données du tableau de bord en UNE lecture : lots périmés / qui expirent aujourd'hui ou bientôt, et tâches en attente
   * (transferts à valider ou à réceptionner, inventaires à valider). Ne porte que sur les magasins que l'utilisateur voit
   * (la pharmacie aussi s'il a le droit Pharmacie). Pas de droit du tout : réponse vide, sans erreur.
   */
  async watch(): Promise<StoresWatch> {
    const empty: StoresWatch = { expiry: { expired: 0, today: 0, soon: 0, lots: [] }, todo: { toApprove: 0, toReceive: 0, toValidateCount: 0 } };
    const session = getLocalSession().user.permissions;
    const canStores = hasPermission(session, P.view);
    const canPharmacy = hasPermission(session, PERMISSIONS.pharmacy.view);
    if (!canStores && !canPharmacy) return empty;
    return runUnit(async (u) => {
      const [all, members, catalog] = await Promise.all([u.list(storesRef), liveMembers(u), u.list(catalogRef)]);
      const day = dayOf(u.now);
      const visible = new Set(all.filter((s) => s.active && ((canStores && seen(members, s.id)) || (s.id === PHARMACY_STORE_ID && canPharmacy))).map((s) => s.id));
      const nameOf = new Map(all.map((s) => [s.id, s.name]));
      const lots: StoreLot[] = [
        ...(visible.has(PHARMACY_STORE_ID) ? (await u.list(pharmacyLotsRef)).map((l) => ({ ...l, storeId: PHARMACY_STORE_ID })) : []),
        ...(await u.list(storeLotsRef)).filter((l) => visible.has(l.storeId)),
      ];
      const expiry = { ...empty.expiry, lots: [] as WatchedLot[] };
      for (const l of lots) {
        if (l.quantity <= 0) continue;
        const state = expiryState(l.expiresAt, day);
        if (state === 'none' || state === 'ok') continue;
        expiry[state] += 1;
        const c = catalog.find((x) => x.id === l.itemId);
        expiry.lots.push({ storeId: l.storeId, storeName: nameOf.get(l.storeId) ?? l.storeId, itemId: l.itemId, label: c?.label ?? l.itemId, lotNumber: l.lotNumber, quantity: l.quantity, unit: c ? unitOf(c) : '', expiresAt: l.expiresAt!, state });
      }
      expiry.lots.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt) || a.label.localeCompare(b.label));
      expiry.lots = expiry.lots.slice(0, 6);
      const has = (storeId: string, right: StoreRight): boolean => effectiveRights(members, storeId, me(), canManage()).rights.includes(right);
      const todo = canStores ? {
        toApprove: (await u.list(transfersRef)).filter((t) => t.status === 'pending' && has(t.fromId, 'validateTransfer')).length,
        toReceive: (await u.list(transfersRef)).filter((t) => t.status === 'inTransit' && has(t.toId, 'receiveTransfer')).length,
        toValidateCount: (await u.list(inventoriesRef)).filter((i) => i.status === 'submitted' && has(i.storeId, 'validateCount')).length,
      } : empty.todo;
      return { expiry, todo };
    });
  },

  /** Personnel actif proposé pour désigner un responsable ou affecter un membre (annuaire du personnel). */
  async staff(): Promise<StaffChoice[]> {
    assertPermission(P.view);
    return (await staffRepo.list()).filter((s) => s.status === 'active').map((s) => ({ id: s.id, name: s.name, role: s.role, })).sort((a, b) => a.name.localeCompare(b.name));
  },

  /** Membres : tous pour un gestionnaire, sinon ceux des magasins où je suis affecté. */
  async members(): Promise<StoreMember[]> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const all = await liveMembers(u);
      const manager = canManage();
      const visible = all.filter((m) => manager || effectiveRights(all, m.storeId, me(), false).member);
      return visible.sort((a, b) => a.name.localeCompare(b.name));
    });
  },

  /** Affecte (ou met à jour) un membre d'un magasin avec ses droits. Réservé au gestionnaire des magasins ou à qui a « tout » dans ce magasin. */
  async saveMember(input: { storeId: string; staffId: string; rights: string[] }): Promise<StoreMember> {
    assertPermission(P.view);
    const directory = await staffRepo.list();
    return runUnit(async (u) => {
      await storeOf(u, input.storeId);
      await requireStoreAdmin(u, input.storeId);
      const rights = normalizeRights(input.rights);
      if (!rights) return refuse('unknownRight');
      if (rights.length === 0) return refuse('rightsRequired');
      const person = directory.find((s) => s.id === input.staffId && s.status === 'active');
      if (!person) return refuse('staffUnknown');
      const id = `${input.storeId}:${person.id}`;
      const existing = await u.get(storeMembersRef, id);
      if (existing?.chief) return refuse('chiefLocked');
      const row: StoreMember = { id, storeId: input.storeId, staffId: person.id, name: person.name, role: person.role, rights };
      return existing ? u.update(storeMembersRef, id, () => row, { action: 'store-member:update' }) : u.insert(storeMembersRef, row, { action: 'store-member:add' });
    });
  },

  async removeMember(id: string): Promise<void> {
    assertPermission(P.view);
    await runUnit(async (u) => {
      const m = await u.get(storeMembersRef, id);
      if (!m) return refuse('memberNotFound');
      await requireStoreAdmin(u, m.storeId);
      if (m.chief) return refuse('chiefLocked');
      await u.update(storeMembersRef, id, (x) => ({ ...x, rights: [] }), { action: 'store-member:remove' });
    });
  },

  async items(): Promise<ItemChoice[]> {
    assertPermission(P.view);
    return runUnit(async (u) => { const catalog = await u.list(catalogRef); return (await stockItems(u)).map((c) => ({ id: c.id, label: c.label, code: c.code, unit: unitOf(c), category: c.category, units: unitsOfItem(c, catalog) })).sort((a, b) => a.label.localeCompare(b.label)) });
  },

  /** Fournisseurs (démo) : lisibles par tout membre d'un magasin, gérés par le gestionnaire des magasins. */
  async suppliers(): Promise<Supplier[]> {
    assertPermission(P.view);
    return (await runUnit((u) => u.list(suppliersRef))).sort((a, b) => a.name.localeCompare(b.name));
  },

  async saveSupplier(input: { id?: string; name: string; phone?: string; note?: string }): Promise<Supplier> {
    assertPermission(P.manage);
    return runUnit(async (u) => {
      const all = await u.list(suppliersRef);
      const problem = validateSupplier(all, { ...(input.id ? { id: input.id } : {}), name: input.name });
      if (problem) return refuse(problem);
      const fields = { name: input.name.trim(), ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}), ...(input.note?.trim() ? { note: input.note.trim() } : {}) };
      if (!input.id) return u.insert(suppliersRef, { id: newId('sup'), active: true, ...fields }, { action: 'supplier:create' });
      if (!all.some((x) => x.id === input.id)) return refuse('supplierUnknown');
      return u.update(suppliersRef, input.id, (x) => ({ id: x.id, active: x.active, ...fields }), { action: 'supplier:update' });
    });
  },

  async setSupplierActive(id: string, active: boolean): Promise<Supplier> {
    assertPermission(P.manage);
    return runUnit(async (u) => {
      if (!(await u.get(suppliersRef, id))) return refuse('supplierUnknown');
      return u.update(suppliersRef, id, (x) => ({ ...x, active }), { action: 'supplier:active' });
    });
  },

  async saveStore(input: { id?: string; code: string; name: string; description: string; chiefId?: string; unitId?: string }): Promise<Store> {
    assertPermission(P.manage);
    // L'annuaire a son propre stockage : on le lit AVANT d'ouvrir l'unité de travail (sinon l'enregistrement reste bloqué).
    const directory = await staffRepo.list();
    const structure = input.unitId ? await orgSource.snapshot() : undefined;
    return runUnit(async (u) => {
      const all = await u.list(storesRef);
      const problem = validateStore(all, { ...(input.id ? { id: input.id } : {}), code: input.code, name: input.name });
      if (problem) return refuse(problem);
      const chief = input.chiefId ? directory.find((x) => x.id === input.chiefId && x.status === 'active') : undefined;
      if (input.chiefId && !chief) return refuse('staffUnknown');
      if (input.unitId && !structure?.units.some((x) => x.id === input.unitId && x.active)) return refuse('orgUnitUnknown');
      const fields = { code: input.code.trim(), name: input.name.trim(), description: input.description.trim(), ...(input.unitId ? { unitId: input.unitId } : {}) };
      let saved: Store;
      if (!input.id) {
        saved = await u.insert(storesRef, { id: newId('store'), kind: 'store', active: true, ...fields, ...(chief ? { chiefName: chief.name, chiefId: chief.id } : {}) }, { action: 'store:create' });
      } else {
        const cur = await storeOf(u, input.id);
        if (cur.system) return refuse('systemLocked');
        saved = await u.update(storesRef, input.id, (s) => { const { chiefName: _n, chiefId: _i, unitId: _u, ...rest } = s; return { ...rest, ...fields, ...(chief ? { chiefName: chief.name, chiefId: chief.id } : {}) }; }, { action: 'store:update' });
      }
      // Le responsable est membre du magasin avec tous les droits ; l'ancien responsable reste membre, avec les mêmes droits, sans l'être de droit.
      for (const m of (await u.list(storeMembersRef)).filter((x) => x.storeId === saved.id && x.chief && x.staffId !== chief?.id)) {
        await u.update(storeMembersRef, m.id, (x) => { const { chief: _c, ...rest } = x; return rest; }, { action: 'store-member:update' });
      }
      if (chief) {
        const id = `${saved.id}:${chief.id}`;
        const row: StoreMember = { id, storeId: saved.id, staffId: chief.id, name: chief.name, role: chief.role, rights: ['all'], chief: true };
        if (await u.get(storeMembersRef, id)) await u.update(storeMembersRef, id, () => row, { action: 'store-member:update' });
        else await u.insert(storeMembersRef, row, { action: 'store-member:add' });
      }
      return saved;
    });
  },

  async setActive(id: string, active: boolean): Promise<Store> {
    assertPermission(P.manage);
    return runUnit(async (u) => {
      const s = await storeOf(u, id);
      if (s.system) return refuse('systemLocked');
      if (!active) {
        if ((await lotsOf(u, id)).some((l) => l.quantity > 0)) return refuse('storeNotEmpty');
        const open = (await u.list(transfersRef)).some((t) => (t.fromId === id || t.toId === id) && (t.status === 'pending' || t.status === 'inTransit'));
        if (open || (await u.list(inventoriesRef)).some((i) => i.storeId === id && (i.status === 'counting' || i.status === 'submitted'))) return refuse('storeBusy');
      }
      return u.update(storesRef, id, (x) => ({ ...x, active }), { action: 'store:active' });
    });
  },

  async stock(storeId: string): Promise<{ rows: StockRow[]; day: string }> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, storeId);
      await requireMember(u, storeId);
      const [lots, catalog, settings] = await Promise.all([lotsOf(u, storeId), u.list(catalogRef), u.list(stockSettingsRef)]);
      const day = dayOf(u.now);
      const byItem = new Map<string, StoreLot[]>();
      for (const l of lots.filter((x) => x.quantity > 0)) byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l]);
      const rows = [...byItem].map(([itemId, mine]): StockRow => {
        const c = catalog.find((x) => x.id === itemId);
        const set = settings.find((x) => x.id === settingId(storeId, itemId));
        return { itemId, label: c?.label ?? itemId, code: c?.code ?? '', unit: c ? unitOf(c) : '', units: c ? unitsOfItem(c, catalog) : [], total: r2(mine.reduce((s, l) => s + l.quantity, 0)), usable: r2(usableQuantity(mine, day)), lots: mine.sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999')), ...(mine.some((l) => l.unitCost !== undefined) ? { value: Math.round(mine.reduce((sum, l) => sum + l.quantity * (l.unitCost ?? 0), 0)) } : {}), ...(set?.alarm !== undefined ? { alarm: set.alarm } : {}), ...(set?.max !== undefined ? { max: set.max } : {}), ...(set?.location ? { location: set.location } : {}) };
      });
      return { rows: rows.sort((a, b) => a.label.localeCompare(b.label)), day };
    });
  },

  /** Fiche de stock d'un article dans un magasin : tous les mouvements, solde après chacun. */
  async card(storeId: string, itemId: string): Promise<{ rows: ReturnType<typeof stockCard>['rows']; entries: number; exits: number; balance: number; /** Péremption de chaque lot cité par la fiche. */ expiries: Record<string, string | null> }> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, storeId);
      await requireMember(u, storeId);
      const lots = await lotsOf(u, storeId);
      return { ...stockCard(await movementsOf(u, storeId), itemId), expiries: Object.fromEntries(lots.filter((l) => l.itemId === itemId).map((l) => [l.id, l.expiresAt])) };
    });
  },

  /** Stock d'alarme, stock maximum et emplacement d'un article dans un magasin (droit d'entrée dans ce magasin ou gestion des magasins). Champ absent = effacé. */
  async saveSetting(input: { storeId: string; itemId: string; alarm?: number | undefined; max?: number | undefined; location?: string | undefined }): Promise<StockSetting> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, input.storeId, true);
      const r = await rightsIn(u, input.storeId);
      if (!r.member || !(r.all || r.rights.includes('receive'))) return refuse('noStoreRight');
      if (!(await u.list(catalogRef)).some((c) => c.id === input.itemId)) return refuse('itemUnknown');
      const problem = validateSetting(input);
      if (problem) return refuse(problem);
      const id = settingId(input.storeId, input.itemId);
      const location = input.location?.trim().slice(0, 80);
      const next: StockSetting = { id, storeId: input.storeId, itemId: input.itemId, ...(input.alarm !== undefined ? { alarm: input.alarm } : {}), ...(input.max !== undefined ? { max: input.max } : {}), ...(location ? { location } : {}) };
      if (!(await u.get(stockSettingsRef, id))) return u.insert(stockSettingsRef, next, { action: 'stock:setting' });
      return u.update(stockSettingsRef, id, () => next, { action: 'stock:setting' });
    });
  },

  /** Mouvements du magasin (les plus récents d'abord), chacun avec le stock de l'article avant et après. */
  async movements(storeId: string): Promise<MovementRow[]> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, storeId);
      await requireMember(u, storeId);
      const asc = (await movementsOf(u, storeId)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
      const running = new Map<string, number>();
      const rows = asc.map((m): MovementRow => {
        const before = running.get(m.itemId) ?? 0;
        const after = r2(before + m.delta);
        running.set(m.itemId, after);
        return { ...m, before, after };
      });
      return rows.reverse();
    });
  },

  async receive(input: { storeId: string; itemId: string; lotNumber: string; quantity: number; expiresAt: string | null; reference?: string; note?: string }): Promise<void> {
    assertPermission(P.view);
    await runUnit(async (u) => {
      if (input.storeId === PHARMACY_STORE_ID) return refuse('pharmacyOwn');
      await storeOf(u, input.storeId, true);
      await requireRight(u, input.storeId, 'receive');
      if (!(await stockItems(u)).some((c) => c.id === input.itemId)) return refuse('itemUnknown');
      const problem = validateReceipt(input, dayOf(u.now));
      if (problem) return refuse(problem);
      await applyDelta(u, input.storeId, input, input.quantity, 'receive', input.reference?.trim() ?? '', input.note?.trim() ?? '');
    });
  },

  /**
   * Entrée groupée : plusieurs articles reçus en même temps sous UN SEUL numéro de lot (un bon de livraison). Tout ou rien :
   * si une ligne est refusée, aucune n'entre en stock.
   */
  async receiveMany(input: ReceiveManyInput): Promise<void> {
    assertPermission(P.view);
    await runUnit(async (u) => { await receiveLines(u, input); });
  },

  async issue(input: { storeId: string; lotId: string; quantity: number; reason: string; detail?: string; factor?: number; confirmEarlier?: boolean }): Promise<void> {
    assertPermission(P.view);
    await runUnit(async (u) => {
      // La consommation interne passe par `consume` : motif, bénéficiaire et plafond ne se contournent pas.
      if (input.reason === 'consumption') return refuse('motifRequired');
      await issueLot(u, input);
    });
  },

  /* ───────── Consommation interne ───────── */
  async motifs(): Promise<ConsumptionMotif[]> {
    assertPermission(P.view);
    return (await runUnit((u) => u.list(consumptionMotifsRef))).sort((a, b) => a.name.localeCompare(b.name));
  },

  async saveMotif(input: { id?: string; name: string; kind: MotifKind; ceilingAmount?: number | undefined; ceilingPeriod?: CeilingPeriod | undefined }): Promise<ConsumptionMotif> {
    assertPermission(PERMISSIONS.administration.manageSettings);
    return runUnit(async (u) => {
      const all = await u.list(consumptionMotifsRef);
      const problem = validateMotif(all, { ...(input.id ? { id: input.id } : {}), name: input.name, ceilingAmount: input.ceilingAmount });
      if (problem) return refuse(problem);
      const fields = { name: input.name.trim(), kind: input.kind, ...(input.ceilingAmount !== undefined ? { ceiling: { amount: input.ceilingAmount, period: input.ceilingPeriod ?? 'month' } } : {}) };
      if (!input.id) return u.insert(consumptionMotifsRef, { id: newId('motif'), active: true, ...fields }, { action: 'motif:create' });
      if (!all.some((x) => x.id === input.id)) return refuse('motifUnknown');
      return u.update(consumptionMotifsRef, input.id, (x) => ({ id: x.id, active: x.active, ...fields }), { action: 'motif:update' });
    });
  },

  async setMotifActive(id: string, active: boolean): Promise<ConsumptionMotif> {
    assertPermission(PERMISSIONS.administration.manageSettings);
    return runUnit(async (u) => {
      if (!(await u.get(consumptionMotifsRef, id))) return refuse('motifUnknown');
      return u.update(consumptionMotifsRef, id, (x) => ({ ...x, active }), { action: 'motif:active' });
    });
  },

  /**
   * Consommation interne : sortie d'un lot du magasin du service pour un motif configuré (soin sans prescription, usage du service, personnel…).
   * Valorisée au prix de revient ; liée au patient, au service ou à l'agent ; le plafond de l'agent (s'il y en a un) est vérifié.
   */
  async consume(input: { storeId: string; lotId: string; quantity: number; factor?: number; motifId: string; patientId?: string; patientName?: string; staffId?: string; unitId?: string; note?: string; confirmEarlier?: boolean }): Promise<Consumption> {
    assertPermission(P.view);
    const staff = input.staffId ? (await staffRepo.list()).find((x) => x.id === input.staffId && x.status === 'active') : undefined;
    return runUnit(async (u) => {
      const motif = await u.get(consumptionMotifsRef, input.motifId);
      if (!motif) return refuse('motifUnknown');
      if (!motif.active) return refuse('motifInactive');
      if (motif.kind === 'patient' && !(input.patientId && input.patientName?.trim())) return refuse('beneficiaryRequired');
      if (motif.kind === 'staff' && !staff) return refuse('beneficiaryRequired');
      const store = await storeOf(u, input.storeId, true);
      const who = motif.kind === 'patient' ? input.patientName!.trim() : motif.kind === 'staff' ? staff!.name : '';
      const note = input.note?.trim() ?? '';
      const done = await issueLot(u, { ...input, reason: 'consumption', label: [motif.name, who, note].filter(Boolean).join(' : ') });
      const day = dayOf(u.now);
      if (motif.kind === 'staff' && motif.ceiling) {
        const verdict = ceilingVerdict(motif, await u.list(consumptionsRef), staff!.id, day, done.value);
        if (verdict.state === 'needsCost') return refuse('ceilingNeedsCost');
        if (verdict.state === 'exceeded') return refuse('ceilingExceeded', { remaining: (verdict.remaining / 100).toFixed(2) });
      }
      const item = (await u.list(catalogRef)).find((c) => c.id === done.lot.itemId);
      const unitId = motif.kind === 'service' ? (input.unitId || store.unitId) : undefined;
      return u.insert(consumptionsRef, {
        id: newId('cons'), at: u.now.toISOString(), day, by: u.ctx.actor.name, storeId: store.id, storeName: store.name, itemId: done.lot.itemId, itemLabel: item?.label ?? done.lot.itemId, lotNumber: done.lot.lotNumber,
        quantity: done.base, unit: item ? unitOf(item) : '', ...(done.value !== undefined ? { value: done.value } : {}), motifId: motif.id, motifName: motif.name, kind: motif.kind,
        ...(motif.kind === 'patient' ? { patientId: input.patientId!, patientName: input.patientName!.trim() } : {}), ...(motif.kind === 'staff' ? { staffId: staff!.id, staffName: staff!.name } : {}),
        ...(unitId ? { unitId } : {}), ...(note ? { note } : {}),
      }, { action: 'consumption:create' });
    });
  },

  /** Consommations internes de la période (bornes comprises), pour les magasins que je peux consulter. */
  async consumptions(range: { from: string; to: string }): Promise<Consumption[]> {
    assertPermission(P.view);
    return (await runUnit(async (u) => {
      const members = await liveMembers(u);
      return (await u.list(consumptionsRef)).filter((c) => seen(members, c.storeId) && c.day >= range.from && c.day <= range.to);
    })).sort((a, b) => b.at.localeCompare(a.at));
  },

  /* ───────── Transferts ───────── */
  async transfers(): Promise<Transfer[]> {
    assertPermission(P.view);
    return (await runUnit(async (u) => { const all = await u.list(transfersRef); const members = await liveMembers(u); return all.filter((t) => seen(members, t.fromId) || seen(members, t.toId)); })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async requestTransfer(input: { fromId: string; toId: string; note: string; lines: { itemId: string; quantity: number }[] }): Promise<Transfer> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const problem = validateTransferDraft(input);
      if (problem) return refuse(problem);
      await requireRight(u, input.fromId, 'transfer');
      const [from, to] = [await storeOf(u, input.fromId, true), await storeOf(u, input.toId, true)];
      const items = await stockItems(u);
      const lines = input.lines.map((l) => {
        const c = items.find((x) => x.id === l.itemId);
        if (!c) return refuse('itemUnknown');
        if (to.kind === 'pharmacy' && c.category !== 'pharmacy') return refuse('itemNotForPharmacy');
        if (from.kind === 'pharmacy' && c.category !== 'pharmacy') return refuse('itemUnknown');
        return { itemId: c.id, label: c.label, requested: l.quantity };
      });
      const all = await u.list(transfersRef);
      const row: Transfer = { id: newId('trf'), number: nextNumber('TR', all, u.now.getFullYear()), fromId: from.id, toId: to.id, status: 'pending', createdAt: u.now.toISOString(), createdBy: u.ctx.actor.name, createdById: u.ctx.actor.id, note: input.note.trim(), lines };
      return u.insert(transfersRef, row, { action: 'transfer:request' });
    });
  },

  /** Validation par le magasin d'origine : prélève les lots (périmés exclus, plus proches de la péremption d'abord) et met le transfert « en route ». Tout ou rien. */
  async approveTransfer(id: string, note?: string): Promise<Transfer> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
      await requireRight(u, t.fromId, 'validateTransfer');
      const problem = validateApproval(t, u.ctx.actor.id, canManage());
      if (problem) return refuse(problem);
      await storeOf(u, t.fromId, true);
      const day = dayOf(u.now);
      const lots = await lotsOf(u, t.fromId);
      const lines: Transfer['lines'] = [];
      for (const line of t.lines) {
        const plan = allocateFefo(lots.filter((l) => l.itemId === line.itemId), line.requested, day);
        if (!plan) return refuse('insufficientItem', { item: line.label });
        for (const p of plan) {
          await applyDelta(u, t.fromId, { itemId: line.itemId, lotId: p.lotId, lotNumber: p.lotNumber, expiresAt: p.expiresAt }, -p.quantity, 'transferOut', t.number, '');
          const lot = lots.find((l) => l.id === p.lotId)!;
          lot.quantity = r2(lot.quantity - p.quantity);
        }
        lines.push({ ...line, sent: plan.map((p) => { const cost = lots.find((l) => l.id === p.lotId)?.unitCost; return { lotId: p.lotId, lotNumber: p.lotNumber, expiresAt: p.expiresAt, quantity: p.quantity, ...(cost !== undefined ? { unitCost: cost } : {}) }; }) });
      }
      return u.update(transfersRef, id, (r) => ({ ...r, status: 'inTransit', lines, validation: { at: u.now.toISOString(), by: u.ctx.actor.name, byId: u.ctx.actor.id, ...(note?.trim() ? { note: note.trim() } : {}) } }), { action: 'transfer:approve' });
    });
  },

  async rejectTransfer(id: string, reason: string): Promise<Transfer> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
      await requireRight(u, t.fromId, 'validateTransfer');
      if (t.status !== 'pending') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      return u.update(transfersRef, id, (r) => ({ ...r, status: 'rejected', rejection: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: reason.trim() } }), { action: 'transfer:reject' });
    });
  },

  /** Annulation : demande en attente (par son auteur ou un valideur) ou transfert en route (le stock retourne au magasin d'origine, lot par lot). */
  async cancelTransfer(id: string, reason: string): Promise<Transfer> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
      if (t.status !== 'pending' && t.status !== 'inTransit') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      const mine = await rightsIn(u, t.fromId);
      const validator = mine.rights.includes('validateTransfer');
      if (!validator && !mine.rights.includes('transfer')) return refuse('noStoreRight');
      if (!validator && (t.status === 'inTransit' || t.createdById !== u.ctx.actor.id)) return refuse('notAllowed');
      if (t.status === 'inTransit') {
        for (const line of t.lines) for (const s of line.sent ?? []) await applyDelta(u, t.fromId, { itemId: line.itemId, lotNumber: s.lotNumber, expiresAt: s.expiresAt }, s.quantity, 'transferIn', t.number, reason.trim(), s.unitCost !== undefined ? { unitCost: s.unitCost } : {});
      }
      return u.update(transfersRef, id, (r) => ({ ...r, status: 'cancelled', cancellation: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: reason.trim() } }), { action: 'transfer:cancel' });
    });
  },

  /** Réception par le magasin de destination : les quantités reçues entrent lot par lot ; tout manque est expliqué et tracé sur le transfert. */
  async receiveTransfer(id: string, received: Record<string, { quantity: number; reason?: string }>, note?: string): Promise<Transfer> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
      await requireRight(u, t.toId, 'receiveTransfer');
      const problem = validateReception(t, received);
      if (problem) return refuse(problem);
      await storeOf(u, t.toId, true);
      const lines: Transfer['lines'] = [];
      for (const line of t.lines) {
        const r = received[line.itemId]!;
        let left = Math.round(r.quantity * 100);
        for (const s of line.sent ?? []) {
          const take = Math.min(left, Math.round(s.quantity * 100));
          if (take <= 0) continue;
          await applyDelta(u, t.toId, { itemId: line.itemId, lotNumber: s.lotNumber, expiresAt: s.expiresAt }, take / 100, 'transferIn', t.number, '', s.unitCost !== undefined ? { unitCost: s.unitCost } : {});
          left -= take;
        }
        lines.push({ ...line, received: r.quantity, ...(r.reason?.trim() ? { shortReason: r.reason.trim() } : {}) });
      }
      return u.update(transfersRef, id, (x) => ({ ...x, status: 'received', lines, reception: { at: u.now.toISOString(), by: u.ctx.actor.name, ...(note?.trim() ? { note: note.trim() } : {}) } }), { action: 'transfer:receive' });
    });
  },

  /* ───────── Inventaires ───────── */
  async inventories(): Promise<Inventory[]> {
    assertPermission(P.view);
    return (await runUnit(async (u) => { const all = await u.list(inventoriesRef); const members = await liveMembers(u); return all.filter((i) => seen(members, i.storeId)); })).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  },

  /** Ouvre un inventaire : photographie du stock du magasin (lots en stock) ; un seul inventaire en cours par magasin. */
  async openInventory(input: { storeId: string; note: string }): Promise<Inventory> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, input.storeId, true);
      await requireRight(u, input.storeId, 'count');
      const all = await u.list(inventoriesRef);
      if (all.some((i) => i.storeId === input.storeId && (i.status === 'counting' || i.status === 'submitted'))) return refuse('inventoryOpen');
      const [lots, catalog] = await Promise.all([lotsOf(u, input.storeId), u.list(catalogRef)]);
      const label = (id: string): string => catalog.find((c) => c.id === id)?.label ?? id;
      const lines: InventoryLine[] = lots.filter((l) => l.quantity > 0).sort((a, b) => label(a.itemId).localeCompare(label(b.itemId)) || (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999'))
        .map((l) => ({ lotId: l.id, itemId: l.itemId, label: label(l.itemId), lotNumber: l.lotNumber, expiresAt: l.expiresAt, expected: l.quantity, counted: null }));
      const row: Inventory = { id: newId('inv'), number: nextNumber('INV', all, u.now.getFullYear()), storeId: input.storeId, status: 'counting', openedAt: u.now.toISOString(), openedBy: u.ctx.actor.name, openedById: u.ctx.actor.id, note: input.note.trim(), lines };
      return u.insert(inventoriesRef, row, { action: 'inventory:open' });
    });
  },

  /** Enregistre le comptage (brouillon) : quantités comptées, motifs des écarts, et lots trouvés au comptage mais absents du système. */
  async saveCount(id: string, input: { counts: Record<string, { counted: number | null; reason?: string }>; added: { itemId: string; lotNumber: string; expiresAt: string | null; counted: number; reason: string }[] }): Promise<Inventory> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      await requireRight(u, inv.storeId, 'count');
      if (inv.status !== 'counting') return refuse('badStatus');
      const catalog = await stockItems(u);
      const existing = inv.lines.filter((l) => !l.lotId.startsWith('new:')).map((l): InventoryLine => {
        const c = input.counts[l.lotId];
        if (!c) return l;
        if (c.counted !== null && (!Number.isFinite(c.counted) || c.counted < 0 || r2(c.counted) !== c.counted)) return refuse('quantityInvalid');
        const { reason: _r, ...rest } = l;
        return { ...rest, counted: c.counted, ...(c.reason?.trim() ? { reason: c.reason.trim() } : {}) };
      });
      const added = input.added.map((a, i): InventoryLine => {
        const item = catalog.find((c) => c.id === a.itemId);
        if (!item) return refuse('itemUnknown');
        if (a.lotNumber.trim() === '') return refuse('lotRequired');
        if (!Number.isFinite(a.counted) || a.counted < 0 || r2(a.counted) !== a.counted) return refuse('quantityInvalid');
        return { lotId: `new:${i + 1}`, itemId: item.id, label: item.label, lotNumber: a.lotNumber.trim(), expiresAt: a.expiresAt, expected: 0, counted: a.counted, ...(a.reason.trim() ? { reason: a.reason.trim() } : {}) };
      });
      return u.update(inventoriesRef, id, (r) => ({ ...r, lines: [...existing, ...added] }), { action: 'inventory:count' });
    });
  },

  async submitInventory(id: string): Promise<Inventory> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      await requireRight(u, inv.storeId, 'count');
      const problem = validateSubmit(inv);
      if (problem) return refuse(problem);
      return u.update(inventoriesRef, id, (r) => ({ ...r, status: 'submitted', submitted: { at: u.now.toISOString(), by: u.ctx.actor.name, byId: u.ctx.actor.id } }), { action: 'inventory:submit' });
    });
  },

  /** Validation : les écarts deviennent des mouvements « inventaire » (tout ou rien) ; refusée si un lot est devenu insuffisant depuis le comptage. */
  async approveInventory(id: string): Promise<Inventory> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      await requireRight(u, inv.storeId, 'validateCount');
      const problem = validateInventoryApproval(inv, u.ctx.actor.id, canManage());
      if (problem) return refuse(problem);
      await storeOf(u, inv.storeId, true);
      const lots = await lotsOf(u, inv.storeId);
      const effects = inventoryEffects(inv, new Map(lots.map((l) => [l.id, l.quantity])));
      if (typeof effects === 'string') return refuse(effects);
      for (const { line, delta } of effects) {
        await applyDelta(u, inv.storeId, { itemId: line.itemId, lotId: line.lotId, lotNumber: line.lotNumber, expiresAt: line.expiresAt }, delta, 'inventory', inv.number, line.reason ?? '');
      }
      return u.update(inventoriesRef, id, (r) => ({ ...r, status: 'validated', validation: { at: u.now.toISOString(), by: u.ctx.actor.name } }), { action: 'inventory:approve' });
    });
  },

  /** Renvoie le comptage à refaire (le valideur demande un nouveau comptage). */
  async returnInventory(id: string, reason: string): Promise<Inventory> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      await requireRight(u, inv.storeId, 'validateCount');
      if (inv.status !== 'submitted') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      const { submitted: _s, ...rest } = inv;
      return u.update(inventoriesRef, id, () => ({ ...rest, status: 'counting', note: `${inv.note ? `${inv.note}\n` : ''}${reason.trim()}` }), { action: 'inventory:return' });
    });
  },

  async cancelInventory(id: string, reason: string): Promise<Inventory> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      await requireRight(u, inv.storeId, 'count');
      if (inv.status !== 'counting' && inv.status !== 'submitted') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      return u.update(inventoriesRef, id, (r) => ({ ...r, status: 'cancelled', cancellation: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: reason.trim() } }), { action: 'inventory:cancel' });
    });
  },
};

export { difference, isQty, sentTotal };
/** Pour les demandes d'approvisionnement : entrée en stock et droits dans le magasin de destination. */
export { liveMembers, receiveLines, requireRight, seen, stockItems, storeOf, unitOf };
