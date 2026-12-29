import { healthClient } from '@/core/api';
import { env } from '@/core/config/env';
import { BusinessRuleError } from '../_shared/business-error';
import { myOrgUnits } from '../structure/org-api-source';
import { orgSource } from '../structure/org-service';
import { apiDeposits, stockItemFrom } from '../administration/deposits-api';
import { maintenanceApi } from '../maintenance/maintenance-api';
import { storesApi } from '../stores/stores-api';
import type { Grants, ServiceExpense, SupplyLine, SupplyRequest, SupplyStatus, SupplyStep } from './supply-rules';
import type { SupplyCan, SupplyItemChoice, SupplySetup } from './supply-service';

/**
 * Demandes d'approvisionnement sur l'API HEALTH (lot A). Même forme que le service local (`supply-service.ts`).
 * Correspondances : `unitId` ↔ `org_unit_id` (unité de la structure CERO ID CORE, avec son nom copié sur la demande) ou, sans CORE, `department_id`, `toStoreId` ↔ `deposit_id`, `itemId` ↔ `catalog_item_id`, `estimate` ↔ `unit_price_minor`, étapes ↔ `steps[]`.
 * Quantités entières (unité de base du stock) ; montants en unités mineures.
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const opt = (v: unknown): number | undefined => (v === null || v === undefined ? undefined : num(v));
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);
const STATUSES: readonly string[] = ['submitted', 'validated', 'checked', 'approved', 'received', 'rejected', 'cancelled'];

export function requestFrom(r: Row): SupplyRequest {
  const steps = rows(r.steps);
  const step = (stage: string): Row | undefined => steps.find((s) => text(s.stage) === stage);
  const asStep = (s: Row | undefined): SupplyStep => ({ by: text(s?.by_name), byId: text(s?.by), at: text(s?.at), ...(text(s?.note) !== '' ? { note: text(s?.note) } : {}) });
  const status = (STATUSES.includes(text(r.status)) ? text(r.status) : 'submitted') as SupplyStatus;
  const lines: SupplyLine[] = rows(r.lines).map((l) => ({
    itemId: text(l.catalog_item_id), label: text(l.label), unit: text(l.unit), requested: num(l.requested),
    ...(opt(l.granted) !== undefined ? { granted: opt(l.granted)! } : {}), ...(opt(l.unit_price_minor) !== undefined ? { estimate: opt(l.unit_price_minor)! } : {}),
    ...(opt(l.received) !== undefined ? { received: opt(l.received)! } : {}), ...(opt(l.unit_cost_minor) !== undefined ? { unitCost: opt(l.unit_cost_minor)! } : {}),
  }));
  const created = step('submitted');
  const out: SupplyRequest = {
    id: text(r.id), number: text(r.number), status, unitId: Number(r.org_unit_id) > 0 ? text(r.org_unit_id) : Number(r.department_id) > 0 ? text(r.department_id) : '', unitName: text(r.unit_name), toStoreId: text(r.deposit_id), toStoreName: text(r.deposit_name),
    subject: text(r.subject), ...(text(r.needed_by) !== '' ? { neededBy: text(r.needed_by) } : {}), lines,
    created: { ...asStep(created), byId: text(r.created_by) || text(created?.by), at: text(created?.at) || text(r.created_at) },
  };
  if (step('validated')) out.validated = asStep(step('validated'));
  if (r.can_validate === true) out.canValidate = true;
  if (Number(r.expense_id) > 0) out.expenseId = text(r.expense_id);
  if (step('checked')) out.checked = asStep(step('checked'));
  if (step('approved')) out.approved = { ...asStep(step('approved')), authorized: num(r.authorized_minor) };
  const got = r.received === null || r.received === undefined ? null : rec(r.received);
  if (got) {
    out.received = {
      by: text(step('received')?.by_name), byId: text(got.by), at: text(got.at), lotNumber: text(got.lot_number), ...(text(got.reference) !== '' ? { reference: text(got.reference) } : {}),
      ...(text(got.supplier_name) !== '' ? { supplierName: text(got.supplier_name) } : {}), amount: num(got.amount_minor), ...(text(got.expense_id) !== '' ? { expenseId: text(got.expense_id) } : {}),
    };
  }
  const closed = step('rejected') ?? step('cancelled');
  if (closed && (status === 'rejected' || status === 'cancelled')) out.closed = { ...asStep(closed), stage: status, reason: text(closed.note) };
  return out;
}

export const createBody = (i: { unitId: string; orgUnit?: { id: string; name: string }; toStoreId: string; subject: string; neededBy?: string; lines: { itemId: string; quantity: number; unitPrice?: number }[] }): Record<string, unknown> => ({
  deposit_id: Number(i.toStoreId),
  ...(i.orgUnit ? { org_unit_id: Number(i.orgUnit.id), unit_name: i.orgUnit.name.trim().slice(0, 150) } : i.unitId !== '' ? { department_id: Number(i.unitId) } : {}), subject: i.subject.trim(), ...(i.neededBy ? { needed_by: i.neededBy } : {}),
  lines: i.lines.map((l) => ({ catalog_item_id: Number(l.itemId), quantity: l.quantity, ...(l.unitPrice !== undefined ? { unit_price_minor: l.unitPrice } : {}) })),
});

export const checkBody = (grants: Grants, note?: string): Record<string, unknown> => ({
  lines: Object.entries(grants).map(([id, g]) => ({ catalog_item_id: Number(id), granted: g.granted, ...(g.estimate !== undefined ? { unit_price_minor: g.estimate } : {}) })),
  ...(note?.trim() ? { note: note.trim() } : {}),
});

export const receiveBody = (i: { lotNumber: string; reference?: string; supplierName?: string; accountId?: string; lines: { itemId: string; quantity: number; unitCost?: number; expiresAt: string | null }[] }): Record<string, unknown> => ({
  lot_number: i.lotNumber.trim(), ...(i.reference?.trim() ? { reference: i.reference.trim() } : {}), ...(i.supplierName ? { supplier_name: i.supplierName } : {}), ...(i.accountId ? { account_id: Number(i.accountId) } : {}),
  lines: i.lines.map((l) => ({ catalog_item_id: Number(l.itemId), quantity: l.quantity, unit_cost_minor: l.unitCost ?? 0, ...(l.expiresAt ? { expires_at: l.expiresAt } : {}) })),
});

/** Articles à stock du catalogue, dans leur unité de base (les unités dérivées sont exclues : l'API compte en unité de base). */
async function stockItems(): Promise<SupplyItemChoice[]> {
  const out: SupplyItemChoice[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const res = await healthClient.get<Row[]>('/catalog-items', { params: { per_page: 100, page, is_active: true } });
    const got = rows(res.data);
    for (const r of got) {
      const h = stockItemFrom(r);
      if (['medication', 'consumable', 'medical_device'].includes(h.nature) && !h.derived) out.push({ id: h.id, label: h.name, code: text(r.code), unit: h.baseUnitLabel || h.unitLabel });
    }
    if (got.length < 100 || page >= (res.meta?.lastPage ?? 1)) break;
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** La configuration de la création d'une demande n'a pas pu être lue : `part` dit quoi (articles ou magasins). */
export class SupplySetupError extends Error {
  constructor(readonly part: 'items' | 'stores' | 'units' | 'noUnit', readonly origin: unknown) { super(`supply.setup.${part}`); }
}

/** Le service demandeur vient de la structure CERO ID CORE dès que CORE est configuré ; sinon des départements de l'API. */
const structureOn = (): boolean => Boolean(env.api.idCore);

/** Unités actives de la structure, avec leur chemin (parents) ; triées par nom. */
export function unitChoices(units: readonly { id: string; name: string; parentId?: string | null; active: boolean }[]): { id: string; name: string; path?: string }[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const pathOf = (u: { parentId?: string | null }): string => {
    const names: string[] = [];
    for (let p = u.parentId ? byId.get(u.parentId) : undefined, n = 0; p && n < 20; p = p.parentId ? byId.get(p.parentId) : undefined, n += 1) names.unshift(p.name);
    return names.join(' › ');
  };
  return units.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, ...(pathOf(u) !== '' ? { path: pathOf(u) } : {}) })).sort((x, y) => x.name.localeCompare(y.name, 'fr'));
}

/** Unité de structure active choisie, avec son nom (copié sur la demande) ; refus si elle n'existe plus ou est désactivée. */
async function structureUnit(id: string): Promise<{ id: string; name: string }> {
  // D'abord les unités de l'utilisateur (pas de droit sur la structure nécessaire) ; sinon la structure entière (demande pour tous les services).
  const own = (await myOrgUnits().catch(() => [])).find((u) => u.id === id);
  if (own) return { id: own.id, name: own.name };
  const unit = (await orgSource.snapshot()).units.find((u) => u.id === id && u.active);
  if (!unit || !Number.isInteger(Number(id))) throw new BusinessRuleError('supply.unitUnknown', {}, 'validation');
  return { id: unit.id, name: unit.name };
}

const unsupported = (): never => { throw new Error('supply.apiUnsupported'); };

/**
 * Magasins proposés pour « Livrer à » : l'API (`stock-deposits?for=supply`) ne renvoie déjà que ceux que l'utilisateur peut viser
 * (membre du magasin, ou magasin du service de soins rattaché à son unité de structure). Le front ne retire que les magasins inactifs :
 * refiltrer sur l'appartenance au magasin écarterait les magasins atteints par le service.
 */
export function deliverableStores(deposits: { id: string; name: string; active: boolean }[]): { id: string; name: string }[] {
  return deposits
    .filter((d) => d.active)
    .map((d) => ({ id: d.id, name: d.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const supplyApi = {
  /** Les droits viennent des permissions de l'utilisateur (voir la page) ; le service local seul en a besoin ici. */
  can(): SupplyCan { return { check: true, approve: true, receive: true }; },

  /** `requestAll` : droit de demander pour tous les services (liste complète de la structure) ; sinon seulement ses unités. */
  async setup(opts?: { requestAll?: boolean }): Promise<SupplySetup> {
    // Les articles et les magasins sont indispensables pour demander ; les services et les fournisseurs sont facultatifs :
    // sans le droit de les lire, la demande reste possible (service demandeur libre, fournisseur saisi à la réception).
    const optional = async <T,>(read: Promise<T>): Promise<T | []> => { try { return await read; } catch { return []; } };
    const [items, deposits, units, suppliers] = await Promise.all([
      stockItems().catch((e: unknown) => { throw new SupplySetupError('items', e); }),
      apiDeposits.listForSupply().catch((e: unknown) => { throw new SupplySetupError('stores', e); }),
      // Avec la structure CORE, le service demandeur est obligatoire : si on ne peut pas la lire (droit manquant, erreur), on bloque au lieu de laisser envoyer sans service.
      structureOn() ? (opts?.requestAll ? orgSource.snapshot().then((o) => unitChoices(o.units)) : myOrgUnits()).catch((e: unknown) => { throw new SupplySetupError('units', e); }) : optional(maintenanceApi.units()),
      optional(storesApi.suppliers()),
    ]);
    // Sans le droit de demander pour tous, il faut appartenir à au moins un service de la structure : on ne laisse pas envoyer une demande sans service.
    if (structureOn() && !opts?.requestAll && units.length === 0) throw new SupplySetupError('noUnit', null);
    return {
      items, stores: deliverableStores(deposits), units,
      suppliers: suppliers.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
    };
  },

  async list(): Promise<SupplyRequest[]> {
    const out: SupplyRequest[] = [];
    for (let page = 1; page <= 50; page += 1) {
      const res = await healthClient.get<Row[]>('/supply-requests', { params: { per_page: 100, page } });
      const got = rows(res.data);
      out.push(...got.map(requestFrom));
      if (got.length < 100 || page >= (res.meta?.lastPage ?? 1)) break;
    }
    return out;
  },

  async create(input: Parameters<typeof createBody>[0]): Promise<SupplyRequest> {
    const orgUnit = structureOn() && input.unitId !== '' ? await structureUnit(input.unitId) : undefined;
    return requestFrom(rec((await healthClient.post<Row>('/supply-requests', createBody({ ...input, ...(orgUnit ? { orgUnit } : {}) }))).data));
  },
  /** Validation par le service demandeur (avant la vérification logistique). */
  validate: async (input: { id: string; note?: string }): Promise<SupplyRequest> =>
    requestFrom(rec((await healthClient.post<Row>(`/supply-requests/${input.id}/validate`, input.note?.trim() ? { note: input.note.trim() } : {})).data)),
  /** Réglage de l'établissement : la validation du service est-elle exigée avant la vérification logistique ? (coché par défaut) */
  async settings(): Promise<{ requireUnitValidation: boolean }> {
    return { requireUnitValidation: rec((await healthClient.get<Row>('/supply-requests/settings')).data).require_unit_validation !== false };
  },
  async updateSettings(requireUnitValidation: boolean): Promise<{ requireUnitValidation: boolean }> {
    return { requireUnitValidation: rec((await healthClient.put<Row>('/supply-requests/settings', { require_unit_validation: requireUnitValidation })).data).require_unit_validation !== false };
  },
  check: async (input: { id: string; grants: Grants; note?: string }): Promise<SupplyRequest> => requestFrom(rec((await healthClient.post<Row>(`/supply-requests/${input.id}/check`, checkBody(input.grants, input.note))).data)),
  approve: async (input: { id: string; authorized?: number; accountId?: string; note?: string }): Promise<SupplyRequest> =>
    requestFrom(rec((await healthClient.post<Row>(`/supply-requests/${input.id}/approve`, { ...(input.authorized !== undefined ? { authorized_minor: input.authorized } : {}), ...(input.accountId ? { account_id: Number(input.accountId) } : {}), ...(input.note?.trim() ? { note: input.note.trim() } : {}) })).data)),
  reject: async (input: { id: string; reason: string }): Promise<SupplyRequest> => requestFrom(rec((await healthClient.post<Row>(`/supply-requests/${input.id}/reject`, { reason: input.reason.trim() })).data)),
  cancel: async (input: { id: string; reason: string }): Promise<SupplyRequest> => requestFrom(rec((await healthClient.post<Row>(`/supply-requests/${input.id}/cancel`, { reason: input.reason.trim() })).data)),

  /** `supplierId` (fournisseur du lot B) devient son nom : l'API de réception garde un texte libre. */
  async receive(input: { id: string; lotNumber: string; reference?: string; supplierId?: string; accountId?: string; lines: { itemId: string; quantity: number; unitCost?: number; expiresAt: string | null }[] }): Promise<SupplyRequest> {
    const supplierName = input.supplierId ? (await storesApi.suppliers()).find((s) => s.id === input.supplierId)?.name : undefined;
    return requestFrom(rec((await healthClient.post<Row>(`/supply-requests/${input.id}/receive`, receiveBody({ ...input, ...(supplierName ? { supplierName } : {}) }))).data));
  },

  /** Les dépenses nées d'une réception sont validées dans l'écran Dépenses de l'API ; il n'y a plus de liste séparée côté approvisionnement. */
  async expenses(): Promise<ServiceExpense[]> { return []; },
  async validateExpense(): Promise<ServiceExpense> { return unsupported(); },
  async cancelExpense(): Promise<ServiceExpense> { return unsupported(); },
};
