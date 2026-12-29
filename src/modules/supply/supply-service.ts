/**
 * Demandes d'approvisionnement (mode local). Circuit : demander → vérifier (logistique) → approuver (administration / finance) → réceptionner.
 * Chaque étape a son droit propre (`health.supply.*`) ; le vérificateur et l'approbateur ne sont jamais le demandeur, ni la même personne.
 * La réception fait entrer la marchandise dans le magasin de destination (même moteur que l'entrée de stock) et crée la dépense du service au montant reçu.
 */
import { assertPermission, getLocalSession } from '@/core/local/session';
import { EXPENSES, createSupplyExpense } from '@/core/local/fake-health/expenses';
import { defineCollection, runUnit, type Unit } from '@/core/local/unit-of-work';
import { hasPermission, PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import type { OrgSnapshot } from '../structure/org-service';
import { orgSource } from '../structure/org-service';
import { liveMembers, PHARMACY_STORE_ID, receiveLines, seen, stockItems, storeOf, storesRef, unitOf } from '../stores/store-service';
import { suppliersRef } from '../stores/suppliers-ref';
import { nextNumber } from '../stores/store-rules';
import {
  authorizedAmount, estimatedTotal, receivedTotal, validateGrants, validateRequest, validateSupplyReception, withGrants,
  type Grants, type ServiceExpense, type SupplyLine, type SupplyProblem, type SupplyRequest,
} from './supply-rules';

export const supplyRequestsRef = defineCollection<SupplyRequest>('health-supply-requests-local');
/** Dépenses des services : alimentées par la réception ; relues par le résultat net par service (rapports). */
export const serviceExpensesRef = defineCollection<ServiceExpense>('health-service-expenses-local');

const PS = PERMISSIONS.supply;
export const SUPPLY_CURRENCY = 'USD';
const refuse = (code: SupplyProblem): never => { throw new BusinessRuleError(`supply.${code}`, {}, 'validation'); };
const newId = (p: string): string => `${p}-${globalThis.crypto.randomUUID().slice(0, 10)}`;
const dayOf = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const can = (p: string): boolean => hasPermission(getLocalSession().user.permissions, p);

export interface SupplyItemChoice { id: string; label: string; code: string; unit: string }
export interface SupplyStoreChoice { id: string; name: string; unitId?: string }
/** `path` : les unités parentes (« Hôpital › Pédiatrie »), pour distinguer deux unités de même nom dans la structure. */
export interface SupplyUnitChoice { id: string; name: string; path?: string }
export interface SupplySetup { items: SupplyItemChoice[]; stores: SupplyStoreChoice[]; units: SupplyUnitChoice[]; suppliers: { id: string; name: string }[] }
export interface SupplyCan { check: boolean; approve: boolean; receive: boolean }

/**
 * Où peut-on demander ? Avec le droit « demander pour tous », partout. Sinon : les dépôts auxquels on est affecté, et les services dont on est
 * responsable ou auxquels appartiennent ces dépôts.
 */
async function scopeOf(u: Unit, org: OrgSnapshot): Promise<{ stores: Set<string> | 'all'; units: Set<string> | 'all' }> {
  if (can(PS.requestAll)) return { stores: 'all', units: 'all' };
  const members = await liveMembers(u);
  const mine = (await u.list(storesRef)).filter((s) => s.active && s.id !== PHARMACY_STORE_ID && seen(members, s.id));
  const me = getLocalSession().user.id;
  const units = new Set<string>([...mine.flatMap((s) => (s.unitId ? [s.unitId] : [])), ...org.units.filter((x) => x.headId === me).map((x) => x.id)]);
  return { stores: new Set(mine.map((s) => s.id)), units };
}
const allowed = (set: Set<string> | 'all', id: string): boolean => set === 'all' || set.has(id);

export const supply = {
  can(): SupplyCan { return { check: can(PS.check), approve: can(PS.approve), receive: can(PS.receive) }; },

  /** Listes de choix du formulaire : articles tenus en stock, dépôts de destination auxquels j'ai accès (hors pharmacie), services, fournisseurs actifs. */
  async setup(_opts?: { requestAll?: boolean }): Promise<SupplySetup> {
    assertPermission(PS.view);
    const org = await orgSource.snapshot();
    return runUnit(async (u) => {
      const [items, stores, suppliers, scope] = await Promise.all([stockItems(u), u.list(storesRef), u.list(suppliersRef), scopeOf(u, org)]);
      return {
        items: items.map((c) => ({ id: c.id, label: c.label, code: c.code, unit: unitOf(c) })).sort((a, b) => a.label.localeCompare(b.label)),
        stores: stores.filter((s) => s.active && s.id !== PHARMACY_STORE_ID && allowed(scope.stores, s.id)).map((s) => ({ id: s.id, name: s.name, ...(s.unitId ? { unitId: s.unitId } : {}) })).sort((a, b) => a.name.localeCompare(b.name)),
        units: org.units.filter((x) => x.active && allowed(scope.units, x.id)).map((x) => ({ id: x.id, name: x.name })),
        suppliers: suppliers.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  },

  /** Ceux qui vérifient, approuvent ou réceptionnent voient toutes les demandes ; le simple demandeur voit les siennes. */
  async list(): Promise<SupplyRequest[]> {
    assertPermission(PS.view);
    const all = can(PS.check) || can(PS.approve) || can(PS.receive);
    const mine = getLocalSession().user.id;
    return runUnit(async (u) => (await u.list(supplyRequestsRef)).filter((r) => all || r.created.byId === mine).sort((a, b) => b.created.at.localeCompare(a.created.at)));
  },

  async create(input: { unitId: string; toStoreId: string; subject: string; neededBy?: string; lines: { itemId: string; quantity: number; unitPrice?: number }[] }): Promise<SupplyRequest> {
    assertPermission(PS.request);
    const org = await orgSource.snapshot();
    return runUnit(async (u) => {
      const problem = validateRequest({ ...input }, dayOf(u.now));
      if (problem) return refuse(problem);
      const unit = org.units.find((x) => x.id === input.unitId && x.active);
      if (!unit) return refuse('serviceRequired');
      const store = await storeOf(u, input.toStoreId, true);
      if (store.id === PHARMACY_STORE_ID) return refuse('pharmacyOwn');
      // Sans le droit « demander pour tous » : seulement pour ses dépôts et ses services.
      const scope = await scopeOf(u, org);
      if (!allowed(scope.stores, store.id) || !allowed(scope.units, unit.id)) return refuse('forbidden');
      const items = await stockItems(u);
      const lines: SupplyLine[] = [];
      for (const l of input.lines) {
        const item = items.find((c) => c.id === l.itemId);
        if (!item) return refuse('itemUnknown');
        lines.push({ itemId: item.id, label: item.label, unit: unitOf(item), requested: l.quantity, ...(l.unitPrice !== undefined ? { estimate: l.unitPrice } : {}) });
      }
      const all = await u.list(supplyRequestsRef);
      const row: SupplyRequest = {
        id: newId('sup'), number: nextNumber('DA', all, u.now.getFullYear()), status: 'submitted', unitId: unit.id, unitName: unit.name, toStoreId: store.id, toStoreName: store.name,
        subject: input.subject.trim(), ...(input.neededBy ? { neededBy: input.neededBy } : {}), lines,
        created: { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString() },
      };
      await u.insert(supplyRequestsRef, row);
      return row;
    });
  },

  /** Vérification logistique : quantités accordées (0 = refusée) et prix estimés facultatifs. */
  async check(input: { id: string; grants: Grants; note?: string }): Promise<SupplyRequest> {
    assertPermission(PS.check);
    return runUnit(async (u) => {
      const r = await u.get(supplyRequestsRef, input.id);
      if (!r) return refuse('notFound');
      if (r.status !== 'submitted') return refuse('badStatus');
      if (r.created.byId === u.ctx.actor.id) return refuse('selfValidation');
      const problem = validateGrants(r.lines, input.grants);
      if (problem) return refuse(problem);
      const next: SupplyRequest = { ...r, status: 'checked', lines: withGrants(r.lines, input.grants), checked: { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString(), ...(input.note?.trim() ? { note: input.note.trim() } : {}) } };
      await u.update(supplyRequestsRef, next.id, () => next);
      return next;
    });
  },

  /** Approbation : autorise un montant (saisi, sinon le total estimé quand chaque ligne a un prix). */
  async approve(input: { id: string; authorized?: number; /** API : categorie de la depense creee a l'approbation (ignoree en local). */ accountId?: string; note?: string }): Promise<SupplyRequest> {
    assertPermission(PS.approve);
    return runUnit(async (u) => {
      const r = await u.get(supplyRequestsRef, input.id);
      if (!r) return refuse('notFound');
      if (r.status !== 'checked' || !r.checked) return refuse('badStatus');
      if (r.created.byId === u.ctx.actor.id) return refuse('selfValidation');
      if (r.checked.byId === u.ctx.actor.id) return refuse('sameValidator');
      // Les prix sont fixés avant toute approbation.
      if (!estimatedTotal(r.lines).complete) return refuse('priceRequired');
      const amount = authorizedAmount(r, input.authorized);
      if ('problem' in amount) return refuse(amount.problem);
      const next: SupplyRequest = { ...r, status: 'approved', approved: { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString(), authorized: amount.amount, ...(input.note?.trim() ? { note: input.note.trim() } : {}) } };
      await u.update(supplyRequestsRef, next.id, () => next);
      return next;
    });
  },

  /** Refus : à l'étape de vérification ou d'approbation, avec un motif obligatoire. */
  async reject(input: { id: string; reason: string }): Promise<SupplyRequest> {
    return close(input.id, input.reason, 'rejected');
  },
  /** Annulation : par le demandeur, ou par celui qui approuve, tant que la marchandise n'est pas reçue. */
  async cancel(input: { id: string; reason: string }): Promise<SupplyRequest> {
    return close(input.id, input.reason, 'cancelled');
  },

  /** Réception : entre en stock dans le magasin de destination et crée la dépense du service au montant réellement reçu. */
  async receive(input: { id: string; lotNumber: string; reference?: string; supplierId?: string; /** API : compte de la dépense née de la réception. */ accountId?: string; lines: { itemId: string; quantity: number; unitCost?: number; expiresAt: string | null }[] }): Promise<SupplyRequest> {
    assertPermission(PS.receive);
    return runUnit(async (u) => {
      const r = await u.get(supplyRequestsRef, input.id);
      if (!r) return refuse('notFound');
      if (r.status !== 'approved' || !r.approved) return refuse('badStatus');
      const problem = validateSupplyReception(r, input.lotNumber, input.lines);
      if (problem) return refuse(problem);
      const supplier = input.supplierId ? await u.get(suppliersRef, input.supplierId) : undefined;
      await receiveLines(u, { storeId: r.toStoreId, lotNumber: input.lotNumber.trim(), reference: input.reference?.trim() || r.number, note: r.subject, ...(input.supplierId ? { supplierId: input.supplierId } : {}), lines: input.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, expiresAt: l.expiresAt, unitCost: l.unitCost! })) });
      const amount = receivedTotal(input.lines.map((l) => ({ quantity: l.quantity, unitCost: l.unitCost! })));
      let expenseId: string | undefined;
      if (amount > 0 && r.unitId) {
        // La dépense est créée dans la liste des dépenses (à valider) ; la fiche du service garde le même identifiant pour le résultat par service.
        const motif = `${r.number} — ${r.subject}`;
        const expenseNo = await createSupplyExpense(u, { amountMinor: amount, currency: SUPPLY_CURRENCY, motif, doneOn: dayOf(u.now), careUnitId: r.unitId });
        const expense: ServiceExpense = { id: expenseNo, unitId: r.unitId, amountMinor: amount, currency: SUPPLY_CURRENCY, motif, doneOn: dayOf(u.now), state: 'pending', requestId: r.id, requestNumber: r.number, storeId: r.toStoreId, createdBy: u.ctx.actor.name };
        await u.insert(serviceExpensesRef, expense);
        expenseId = expense.id;
      }
      const lines = r.lines.map((l) => { const got = input.lines.find((x) => x.itemId === l.itemId); return got ? { ...l, received: got.quantity, unitCost: got.unitCost! } : l; });
      const next: SupplyRequest = { ...r, status: 'received', lines, received: { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString(), lotNumber: input.lotNumber.trim(), ...(input.reference?.trim() ? { reference: input.reference.trim() } : {}), ...(supplier ? { supplierName: supplier.name } : {}), amount, ...(expenseId ? { expenseId } : {}) } };
      await u.update(supplyRequestsRef, next.id, () => next);
      return next;
    });
  },

  /** Validation d'une dépense de service en attente (même droit que les autres dépenses). */
  async validateExpense(id: string): Promise<ServiceExpense> { return decide(id, 'validated', PERMISSIONS.expenses.validate); },
  /** Annulation d'une dépense de service en attente. */
  async cancelExpense(id: string): Promise<ServiceExpense> { return decide(id, 'cancelled', PERMISSIONS.expenses.cancel); },

  /** Dépenses des services sur une période (jours AAAA-MM-JJ, bornes comprises). */
  async expenses(range: { from: string; to: string }): Promise<ServiceExpense[]> {
    assertPermission(PS.view);
    // Le statut vient de la liste des dépenses (validée ou annulée là-bas) : une seule source de vérité.
    return runUnit(async (u) => {
      const real = new Map((await u.list(EXPENSES)).map((x) => [x.id, x.state]));
      return (await u.list(serviceExpensesRef)).filter((e) => e.doneOn >= range.from && e.doneOn <= range.to).map((e) => ({ ...e, state: real.get(e.id) ?? e.state })).sort((a, b) => b.doneOn.localeCompare(a.doneOn));
    });
  },
};

async function decide(id: string, state: 'validated' | 'cancelled', permission: string): Promise<ServiceExpense> {
  assertPermission(permission);
  return runUnit(async (u) => {
    const e = await u.get(serviceExpensesRef, id);
    if (!e) return refuse('notFound');
    if (e.state !== 'pending') return refuse('badStatus');
    const next: ServiceExpense = { ...e, state };
    await u.update(serviceExpensesRef, next.id, () => next);
    return next;
  });
}

async function close(id: string, reason: string, stage: 'rejected' | 'cancelled'): Promise<SupplyRequest> {
  assertPermission(PS.view);
  return runUnit(async (u) => {
    const r = await u.get(supplyRequestsRef, id);
    if (!r) return refuse('notFound');
    if (reason.trim() === '') return refuse('reasonRequired');
    const own = r.created.byId === u.ctx.actor.id;
    if (stage === 'rejected') {
      const allowed = (r.status === 'submitted' && can(PS.check)) || (r.status === 'checked' && can(PS.approve));
      if (!allowed) return refuse(r.status === 'submitted' || r.status === 'checked' ? 'forbidden' : 'badStatus');
    } else {
      if (r.status === 'received' || r.status === 'rejected' || r.status === 'cancelled') return refuse('badStatus');
      if (!own && !can(PS.approve)) return refuse('forbidden');
    }
    const next: SupplyRequest = { ...r, status: stage, closed: { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString(), note: reason.trim(), stage, reason: reason.trim() } };
    await u.update(supplyRequestsRef, next.id, () => next);
    return next;
  });
}
