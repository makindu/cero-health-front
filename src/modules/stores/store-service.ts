import { assertPermission, getLocalSession } from '@/core/local/session';
import { defineCollection, runUnit, type Unit } from '@/core/local/unit-of-work';
import { hasPermission, PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { catalogRef } from '../finance/collections';
import { holdsStock } from '../pharmacy/packaging';
import { lotsRef as pharmacyLotsRef, movementsRef as pharmacyMovementsRef } from '../pharmacy/collections';
import {
  allocateFefo, difference, inventoryEffects, isQty, nextNumber, sameLot, sentTotal, stockCard, usableQuantity, validateApproval, validateInventoryApproval, validateIssue, validateReception,
  validateReceipt, validateStore, validateSubmit, validateTransferDraft,
  type Inventory, type InventoryLine, type MoveKind, type Store, type StoreLot, type StoreMovement, type StoreProblem, type Transfer,
} from './store-rules';

/** Identifiant fixe du magasin « Pharmacie » : son stock est celui du module Pharmacie (mêmes lots, mêmes mouvements). */
export const PHARMACY_STORE_ID = 'store-pharmacy';
export const STORE_COLLECTIONS = {
  stores: 'health-stores-local', lots: 'health-store-lots-local', movements: 'health-store-movements-local', transfers: 'health-store-transfers-local', inventories: 'health-store-inventories-local',
} as const;

const PHARMACY_STORE: Store = { id: PHARMACY_STORE_ID, code: 'PHARM', name: 'Pharmacie', kind: 'pharmacy', description: '', active: true, system: true };
export const storesRef = defineCollection<Store>(STORE_COLLECTIONS.stores, [PHARMACY_STORE]);
export const storeLotsRef = defineCollection<StoreLot>(STORE_COLLECTIONS.lots);
export const storeMovementsRef = defineCollection<StoreMovement>(STORE_COLLECTIONS.movements);
export const transfersRef = defineCollection<Transfer>(STORE_COLLECTIONS.transfers);
export const inventoriesRef = defineCollection<Inventory>(STORE_COLLECTIONS.inventories);

const P = PERMISSIONS.stores;
const refuse = (code: StoreProblem | string, params: Record<string, string | number> = {}): never => { throw new BusinessRuleError(`stores.${code}`, params, 'validation'); };
const conflict = (code: string): never => { throw new BusinessRuleError(`stores.${code}`, {}, 'conflict'); };
const r2 = (n: number): number => Math.round(n * 100) / 100;
const dayOf = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const canManage = (): boolean => hasPermission(getLocalSession().user.permissions, P.manage);
const newId = (p: string): string => `${p}-${globalThis.crypto.randomUUID().slice(0, 10)}`;

export interface ItemChoice { id: string; label: string; code: string; unit: string; category: string }
export interface MovementRow extends StoreMovement { before: number; after: number }
export interface StockRow { itemId: string; label: string; code: string; unit: string; total: number; usable: number; lots: StoreLot[] }
export interface StoreOverview { store: Store; references: number; lots: number }

async function storeOf(u: Unit, id: string, mustBeActive = false): Promise<Store> {
  const s = await u.get(storesRef, id);
  if (!s) return refuse('storeUnknown');
  if (mustBeActive && !s.active) return refuse('storeInactive');
  return s;
}

/** Articles tenus en stock : produits du catalogue qui portent un stock (pas les unités dérivées), pharmacie et consommables. */
async function stockItems(u: Unit) {
  return (await u.list(catalogRef)).filter((c) => c.active && (c.category === 'pharmacy' || c.category === 'consumable') && holdsStock(c));
}
const unitOf = (c: { baseUnit?: string; unit?: string }): string => c.baseUnit ?? c.unit ?? '';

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
    return { id: m.id, at: m.at, by: m.by, storeId, itemId: m.itemId, lotId: m.lotId, lotNumber: number.get(m.lotId) ?? '', delta: m.delta, kind, ...(m.ref ? { ref: m.ref } : {}), ...(m.reason ? { reason: m.reason } : {}) };
  });
}

/**
 * Applique une variation de stock à un lot d'un magasin (création du lot si besoin) et trace le mouvement.
 * Pharmacie : écrit dans les lots et mouvements du module Pharmacie (un seul stock). Jamais de stock négatif.
 */
async function applyDelta(u: Unit, storeId: string, spec: { itemId: string; lotId?: string; lotNumber: string; expiresAt: string | null }, delta: number, kind: MoveKind, ref: string, reason: string): Promise<string> {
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
  const at = u.now.toISOString();
  const by = u.ctx.actor.name;
  let lotId = found?.id ?? '';
  if (found) {
    await u.update(pharmacy ? pharmacyLotsRef : storeLotsRef, found.id, (l) => ({ ...l, quantity: next }), { action: 'store:lot' });
  } else {
    lotId = newId('lot');
    if (pharmacy) await u.insert(pharmacyLotsRef, { id: lotId, itemId: spec.itemId, lotNumber: spec.lotNumber.trim(), expiresAt: spec.expiresAt, quantity: next }, { action: 'store:lot' });
    else await u.insert(storeLotsRef, { id: lotId, storeId, itemId: spec.itemId, lotNumber: spec.lotNumber.trim(), expiresAt: spec.expiresAt, quantity: next }, { action: 'store:lot' });
  }
  const lotNumber = found?.lotNumber ?? spec.lotNumber.trim();
  if (pharmacy) {
    await u.insert(pharmacyMovementsRef, { id: newId('mov'), at, by, itemId: spec.itemId, lotId, delta, kind: delta > 0 ? 'receive' : 'adjust', ref, reason }, { action: 'store:movement' });
  } else {
    await u.insert(storeMovementsRef, { id: newId('smv'), at, by, storeId, itemId: spec.itemId, lotId, lotNumber, delta, kind, ref, reason }, { action: 'store:movement' });
  }
  return lotId;
}

const reasonText = (reason: string, detail?: string): string => (detail && detail.trim() ? `${reason} : ${detail.trim()}` : reason);

export const stores = {
  async list(): Promise<StoreOverview[]> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      const [all, lots, pharmacyLots] = await Promise.all([u.list(storesRef), u.list(storeLotsRef), u.list(pharmacyLotsRef)]);
      return all.sort((a, b) => Number(Boolean(b.system)) - Number(Boolean(a.system)) || a.name.localeCompare(b.name)).map((store) => {
        const mine = store.id === PHARMACY_STORE_ID ? pharmacyLots.filter((l) => l.quantity > 0) : lots.filter((l) => l.storeId === store.id && l.quantity > 0);
        return { store, references: new Set(mine.map((l) => l.itemId)).size, lots: mine.length };
      });
    });
  },

  async items(): Promise<ItemChoice[]> {
    assertPermission(P.view);
    return runUnit(async (u) => (await stockItems(u)).map((c) => ({ id: c.id, label: c.label, code: c.code, unit: unitOf(c), category: c.category })).sort((a, b) => a.label.localeCompare(b.label)));
  },

  async saveStore(input: { id?: string; code: string; name: string; description: string; chiefName: string }): Promise<Store> {
    assertPermission(P.manage);
    return runUnit(async (u) => {
      const all = await u.list(storesRef);
      const problem = validateStore(all, { ...(input.id ? { id: input.id } : {}), code: input.code, name: input.name });
      if (problem) return refuse(problem);
      const fields = { code: input.code.trim(), name: input.name.trim(), description: input.description.trim(), ...(input.chiefName.trim() ? { chiefName: input.chiefName.trim() } : {}) };
      if (!input.id) return u.insert(storesRef, { id: newId('store'), kind: 'store', active: true, ...fields }, { action: 'store:create' });
      const cur = await storeOf(u, input.id);
      if (cur.system) return refuse('systemLocked');
      return u.update(storesRef, input.id, (s) => { const { chiefName: _drop, ...rest } = s; return { ...rest, ...fields }; }, { action: 'store:update' });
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
      const [lots, catalog] = await Promise.all([lotsOf(u, storeId), u.list(catalogRef)]);
      const day = dayOf(u.now);
      const byItem = new Map<string, StoreLot[]>();
      for (const l of lots.filter((x) => x.quantity > 0)) byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l]);
      const rows = [...byItem].map(([itemId, mine]): StockRow => {
        const c = catalog.find((x) => x.id === itemId);
        return { itemId, label: c?.label ?? itemId, code: c?.code ?? '', unit: c ? unitOf(c) : '', total: r2(mine.reduce((s, l) => s + l.quantity, 0)), usable: r2(usableQuantity(mine, day)), lots: mine.sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999')) };
      });
      return { rows: rows.sort((a, b) => a.label.localeCompare(b.label)), day };
    });
  },

  /** Fiche de stock d'un article dans un magasin : tous les mouvements, solde après chacun. */
  async card(storeId: string, itemId: string): Promise<{ rows: ReturnType<typeof stockCard>['rows']; entries: number; exits: number; balance: number }> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, storeId);
      return stockCard(await movementsOf(u, storeId), itemId);
    });
  },

  /** Mouvements du magasin (les plus récents d'abord), chacun avec le stock de l'article avant et après. */
  async movements(storeId: string): Promise<MovementRow[]> {
    assertPermission(P.view);
    return runUnit(async (u) => {
      await storeOf(u, storeId);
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
    assertPermission(P.move);
    await runUnit(async (u) => {
      if (input.storeId === PHARMACY_STORE_ID) return refuse('pharmacyOwn');
      await storeOf(u, input.storeId, true);
      if (!(await stockItems(u)).some((c) => c.id === input.itemId)) return refuse('itemUnknown');
      const problem = validateReceipt(input, dayOf(u.now));
      if (problem) return refuse(problem);
      await applyDelta(u, input.storeId, input, input.quantity, 'receive', input.reference?.trim() ?? '', input.note?.trim() ?? '');
    });
  },

  async issue(input: { storeId: string; lotId: string; quantity: number; reason: string; detail?: string }): Promise<void> {
    assertPermission(P.move);
    await runUnit(async (u) => {
      if (input.storeId === PHARMACY_STORE_ID) return refuse('pharmacyOwn');
      await storeOf(u, input.storeId, true);
      const lot = (await lotsOf(u, input.storeId)).find((l) => l.id === input.lotId);
      const problem = validateIssue(lot, input);
      if (problem) return refuse(problem);
      await applyDelta(u, input.storeId, { itemId: lot!.itemId, lotId: lot!.id, lotNumber: lot!.lotNumber, expiresAt: lot!.expiresAt }, -input.quantity, 'issue', '', reasonText(input.reason, input.detail));
    });
  },

  /* ───────── Transferts ───────── */
  async transfers(): Promise<Transfer[]> {
    assertPermission(P.view);
    return (await runUnit((u) => u.list(transfersRef))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async requestTransfer(input: { fromId: string; toId: string; note: string; lines: { itemId: string; quantity: number }[] }): Promise<Transfer> {
    assertPermission(P.move);
    return runUnit(async (u) => {
      const problem = validateTransferDraft(input);
      if (problem) return refuse(problem);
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
    assertPermission(P.validate);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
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
        lines.push({ ...line, sent: plan.map((p) => ({ lotId: p.lotId, lotNumber: p.lotNumber, expiresAt: p.expiresAt, quantity: p.quantity })) });
      }
      return u.update(transfersRef, id, (r) => ({ ...r, status: 'inTransit', lines, validation: { at: u.now.toISOString(), by: u.ctx.actor.name, byId: u.ctx.actor.id, ...(note?.trim() ? { note: note.trim() } : {}) } }), { action: 'transfer:approve' });
    });
  },

  async rejectTransfer(id: string, reason: string): Promise<Transfer> {
    assertPermission(P.validate);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
      if (t.status !== 'pending') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      return u.update(transfersRef, id, (r) => ({ ...r, status: 'rejected', rejection: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: reason.trim() } }), { action: 'transfer:reject' });
    });
  },

  /** Annulation : demande en attente (par son auteur ou un valideur) ou transfert en route (le stock retourne au magasin d'origine, lot par lot). */
  async cancelTransfer(id: string, reason: string): Promise<Transfer> {
    assertPermission(P.move);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
      if (t.status !== 'pending' && t.status !== 'inTransit') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      const validator = hasPermission(getLocalSession().user.permissions, P.validate);
      if (!validator && (t.status === 'inTransit' || t.createdById !== u.ctx.actor.id)) return refuse('notAllowed');
      if (t.status === 'inTransit') {
        for (const line of t.lines) for (const s of line.sent ?? []) await applyDelta(u, t.fromId, { itemId: line.itemId, lotNumber: s.lotNumber, expiresAt: s.expiresAt }, s.quantity, 'transferIn', t.number, reason.trim());
      }
      return u.update(transfersRef, id, (r) => ({ ...r, status: 'cancelled', cancellation: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: reason.trim() } }), { action: 'transfer:cancel' });
    });
  },

  /** Réception par le magasin de destination : les quantités reçues entrent lot par lot ; tout manque est expliqué et tracé sur le transfert. */
  async receiveTransfer(id: string, received: Record<string, { quantity: number; reason?: string }>, note?: string): Promise<Transfer> {
    assertPermission(P.move);
    return runUnit(async (u) => {
      const t = (await u.get(transfersRef, id)) ?? conflict('notFound');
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
          await applyDelta(u, t.toId, { itemId: line.itemId, lotNumber: s.lotNumber, expiresAt: s.expiresAt }, take / 100, 'transferIn', t.number, '');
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
    return (await runUnit((u) => u.list(inventoriesRef))).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  },

  /** Ouvre un inventaire : photographie du stock du magasin (lots en stock) ; un seul inventaire en cours par magasin. */
  async openInventory(input: { storeId: string; note: string }): Promise<Inventory> {
    assertPermission(P.move);
    return runUnit(async (u) => {
      await storeOf(u, input.storeId, true);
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
    assertPermission(P.move);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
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
    assertPermission(P.move);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      const problem = validateSubmit(inv);
      if (problem) return refuse(problem);
      return u.update(inventoriesRef, id, (r) => ({ ...r, status: 'submitted', submitted: { at: u.now.toISOString(), by: u.ctx.actor.name, byId: u.ctx.actor.id } }), { action: 'inventory:submit' });
    });
  },

  /** Validation : les écarts deviennent des mouvements « inventaire » (tout ou rien) ; refusée si un lot est devenu insuffisant depuis le comptage. */
  async approveInventory(id: string): Promise<Inventory> {
    assertPermission(P.validate);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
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
    assertPermission(P.validate);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      if (inv.status !== 'submitted') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      const { submitted: _s, ...rest } = inv;
      return u.update(inventoriesRef, id, () => ({ ...rest, status: 'counting', note: `${inv.note ? `${inv.note}\n` : ''}${reason.trim()}` }), { action: 'inventory:return' });
    });
  },

  async cancelInventory(id: string, reason: string): Promise<Inventory> {
    assertPermission(P.move);
    return runUnit(async (u) => {
      const inv = (await u.get(inventoriesRef, id)) ?? conflict('notFound');
      if (inv.status !== 'counting' && inv.status !== 'submitted') return refuse('badStatus');
      if (reason.trim() === '') return refuse('reasonRequired');
      return u.update(inventoriesRef, id, (r) => ({ ...r, status: 'cancelled', cancellation: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: reason.trim() } }), { action: 'inventory:cancel' });
    });
  },
};

export { difference, isQty, sentTotal };
