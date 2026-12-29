import { healthClient } from '@/core/api';
import type { CeilingPeriod, ConsumptionMotif, MotifKind, Supplier } from './store-rules';

/**
 * Stock sur l'API HEALTH (lot B) : fournisseurs et motifs de consommation. Mêmes formes que le service local (`store-service.ts`).
 * Montants en unités mineures, comme l'API (plafond d'un motif = `ceiling.amount_minor`).
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);

export function supplierFrom(r: Row): Supplier {
  return { id: text(r.id), name: text(r.name), ...(text(r.phone) !== '' ? { phone: text(r.phone) } : {}), ...(text(r.note) !== '' ? { note: text(r.note) } : {}), active: r.active !== false };
}

export function motifFrom(r: Row): ConsumptionMotif {
  const c = r.ceiling === null || r.ceiling === undefined ? null : rec(r.ceiling);
  const period = c ? text(c.period) : '';
  return {
    id: text(r.id), name: text(r.name), kind: text(r.kind) as MotifKind, active: r.active !== false,
    ...(c ? { ceiling: { amount: Number(c.amount_minor) || 0, period: (['day', 'week', 'month'].includes(period) ? period : 'month') as CeilingPeriod } } : {}),
  };
}

export const storesApi = {
  suppliers: async (): Promise<Supplier[]> => rows((await healthClient.get<Row[]>('/suppliers')).data).map(supplierFrom).sort((a, b) => a.name.localeCompare(b.name)),

  saveSupplier: async (input: { id?: string; name: string; phone?: string; note?: string }): Promise<Supplier> => {
    const body = { name: input.name.trim(), phone: input.phone?.trim() || null, note: input.note?.trim() || null };
    const res = input.id ? await healthClient.put<Row>(`/suppliers/${input.id}`, body) : await healthClient.post<Row>('/suppliers', body);
    return supplierFrom(rec(res.data));
  },

  setSupplierActive: async (id: string, active: boolean): Promise<Supplier> => supplierFrom(rec((await healthClient.post<Row>(`/suppliers/${id}/active`, { active })).data)),

  motifs: async (): Promise<ConsumptionMotif[]> => rows((await healthClient.get<Row[]>('/consumption-motifs')).data).map(motifFrom).sort((a, b) => a.name.localeCompare(b.name)),

  /** La nature (patient, service, personnel, autre) ne change jamais : elle n'est envoyée qu'à la création. */
  saveMotif: async (input: { id?: string; name: string; kind: MotifKind; ceilingAmount?: number | undefined; ceilingPeriod?: CeilingPeriod | undefined }): Promise<ConsumptionMotif> => {
    const ceiling = input.ceilingAmount !== undefined ? { ceiling_minor: input.ceilingAmount, ceiling_period: input.ceilingPeriod ?? 'month' } : { ceiling_minor: null, ceiling_period: null };
    const res = input.id
      ? await healthClient.put<Row>(`/consumption-motifs/${input.id}`, { name: input.name.trim(), ...ceiling })
      : await healthClient.post<Row>('/consumption-motifs', { name: input.name.trim(), kind: input.kind, ...ceiling });
    return motifFrom(rec(res.data));
  },

  setMotifActive: async (id: string, active: boolean): Promise<ConsumptionMotif> => motifFrom(rec((await healthClient.post<Row>(`/consumption-motifs/${id}/active`, { active })).data)),
};
