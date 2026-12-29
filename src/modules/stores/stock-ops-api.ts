import { healthClient } from '@/core/api';

/** Achats et consommations internes sur l'API HEALTH (lot B). Montants en unités mineures, dans la devise de l'établissement. */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);
const keyed = (key: string): { headers: Record<string, string> } => ({ headers: { 'Idempotency-Key': key } });

export interface PurchaseLine { itemId: string; label: string; unit: string; quantity: number; unitCostMinor: number | null; totalMinor: number; expiresAt: string }
export interface Purchase {
  id: string; number: string; depositId: string; depositName: string; supplierName: string; lotNumber: string; reference: string; note: string;
  currency: string; totalMinor: number; receivedOn: string; lines: PurchaseLine[];
}
export interface PurchaseInput { depositId: string; supplierId: string; lotNumber: string; reference: string; note: string; lines: { itemId: string; quantity: number; unitCostMinor: number | undefined; expiresAt: string }[] }

export interface InternalConsumption {
  id: string; day: string; depositName: string; itemLabel: string; unit: string; quantity: number; valueMinor: number | null; currency: string;
  motifName: string; kind: string; beneficiary: string; note: string;
}
export interface ConsumeInput { depositId: string; itemId: string; quantity: number; motifId: string; patientId?: string; staffId?: string; departmentId?: string; note?: string }

export function purchaseFrom(r: Row): Purchase {
  return {
    id: text(r.id), number: text(r.number), depositId: text(r.deposit_id), depositName: text(r.deposit_name), supplierName: text(r.supplier_name), lotNumber: text(r.lot_number),
    reference: text(r.reference), note: text(r.note), currency: text(r.currency), totalMinor: num(r.total_minor), receivedOn: text(r.received_on),
    lines: rows(r.lines).map((l) => ({
      itemId: text(l.catalog_item_id), label: text(l.label), unit: text(l.unit), quantity: num(l.quantity), unitCostMinor: l.unit_cost_minor === null || l.unit_cost_minor === undefined ? null : num(l.unit_cost_minor),
      totalMinor: num(l.total_minor), expiresAt: text(l.expires_at),
    })),
  };
}

export function consumptionFrom(r: Row): InternalConsumption {
  return {
    id: text(r.id), day: text(r.day), depositName: text(r.deposit_name), itemLabel: text(r.item_label), unit: text(r.unit), quantity: num(r.quantity),
    valueMinor: r.value_minor === null || r.value_minor === undefined ? null : num(r.value_minor), currency: text(r.currency), motifName: text(r.motif_name), kind: text(r.kind),
    beneficiary: text(r.patient_name) || text(r.staff_name) || text(r.unit_name), note: text(r.note),
  };
}

export const purchaseBody = (i: PurchaseInput): Record<string, unknown> => ({
  deposit_id: Number(i.depositId), ...(i.supplierId !== '' ? { supplier_id: Number(i.supplierId) } : {}), lot_number: i.lotNumber.trim(),
  ...(i.reference.trim() !== '' ? { reference: i.reference.trim() } : {}), ...(i.note.trim() !== '' ? { note: i.note.trim() } : {}),
  lines: i.lines.map((l) => ({ catalog_item_id: Number(l.itemId), quantity: l.quantity, ...(l.unitCostMinor !== undefined ? { unit_cost_minor: l.unitCostMinor } : {}), ...(l.expiresAt !== '' ? { expires_at: l.expiresAt } : {}) })),
});

/** Le bénéficiaire dépend de la nature du motif : patient, service (département) ou agent ; la nature « autre » n'en a pas. */
export const consumeBody = (i: ConsumeInput): Record<string, unknown> => ({
  deposit_id: Number(i.depositId), catalog_item_id: Number(i.itemId), quantity: i.quantity, motif_id: Number(i.motifId),
  ...(i.patientId ? { patient_id: Number(i.patientId) } : {}), ...(i.staffId ? { staff_id: Number(i.staffId) } : {}), ...(i.departmentId ? { department_id: Number(i.departmentId) } : {}),
  ...(i.note?.trim() ? { note: i.note.trim() } : {}),
});

export const apiStockOps = {
  purchases: async (q: { depositId?: string; from?: string; to?: string }): Promise<Purchase[]> => {
    const params: Record<string, string | number> = { per_page: 100 };
    if (q.depositId) params.deposit_id = q.depositId;
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    return rows((await healthClient.get<Row[]>('/purchases', { params })).data).map(purchaseFrom);
  },
  purchase: async (id: string): Promise<Purchase> => purchaseFrom(rec((await healthClient.get<Row>(`/purchases/${id}`)).data)),
  createPurchase: async (input: PurchaseInput, key: string): Promise<Purchase> => purchaseFrom(rec((await healthClient.post<Row>('/purchases', purchaseBody(input), keyed(key))).data)),

  consumptions: async (q: { depositId?: string; motifId?: string; from?: string; to?: string }): Promise<InternalConsumption[]> => {
    const params: Record<string, string | number> = { per_page: 100 };
    if (q.depositId) params.deposit_id = q.depositId;
    if (q.motifId) params.motif_id = q.motifId;
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    return rows((await healthClient.get<Row[]>('/internal-consumptions', { params })).data).map(consumptionFrom);
  },
  consume: async (input: ConsumeInput, key: string): Promise<InternalConsumption> => consumptionFrom(rec((await healthClient.post<Row>('/internal-consumptions', consumeBody(input), keyed(key))).data)),
};
