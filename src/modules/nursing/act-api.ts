import { healthClient } from '@/core/api';
import type { ActOrder, ActPaymentState } from './act-rules';
import type { ActOrderView } from './act-service';

/**
 * Actes prescrits sur l'API réelle (/act-orders). La facture est créée par le serveur avec la prescription ; le serveur refuse un acte non réglé
 * (sauf dispense de la catégorie du patient) et tout total supérieur à la quantité prescrite.
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const STATES: readonly ActPaymentState[] = ['paid', 'waived', 'credit', 'unpaid', 'invoiceCancelled'];

export function actOrderFromApi(raw: Row): ActOrderView {
  const invoice = rec(raw.invoice);
  const cancellation = rec(raw.cancellation);
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).map((l) => {
    const r = rec(l);
    return { catalogItemId: text(r.catalog_item_id), code: '', label: text(r.label), quantity: Number(r.quantity) || 0 };
  });
  const state = text(raw.payment_state) as ActPaymentState;
  const order: ActOrder = {
    id: text(raw.id),
    number: text(raw.number),
    patientId: text(raw.patient_id),
    patientName: '',
    ...(raw.consultation_id ? { consultationId: text(raw.consultation_id) } : {}),
    prescriber: text(raw.prescribed_by),
    prescribedAt: text(raw.prescribed_at),
    status: raw.status === 'cancelled' ? 'cancelled' : 'active',
    lines,
    note: text(raw.note),
    invoiceId: text(invoice.id),
    ...(raw.status === 'cancelled' ? { cancellation: { at: text(cancellation.at), by: text(cancellation.by), reason: text(cancellation.reason) } } : {}),
  };
  return { order, paymentState: STATES.includes(state) ? state : 'unpaid', cleared: raw.cleared === true, paymentWaived: raw.payment_waived === true };
}

export const actApi = {
  list: async (patientId: string): Promise<ActOrderView[]> => {
    if (!patientId) return [];
    const res = await healthClient.get<Row[]>('/act-orders', { params: { patient_id: patientId } });
    return (Array.isArray(res.data) ? res.data : []).map((r) => actOrderFromApi(rec(r)));
  },

  catalog: async (): Promise<{ id: string; code: string; label: string }[]> => {
    const res = await healthClient.get<Row[]>('/act-catalog');
    return (Array.isArray(res.data) ? res.data : []).map((r) => ({ id: text(rec(r).id), code: '', label: text(rec(r).label) }));
  },

  order: async (input: { patientId: string; lines: { catalogItemId: string; quantity: number }[]; note: string; consultationId?: string }): Promise<ActOrderView> => {
    const consultation = Number(input.consultationId);
    const res = await healthClient.post<Row>('/act-orders', {
      patient_id: Number(input.patientId),
      ...(input.consultationId && Number.isFinite(consultation) && consultation > 0 ? { consultation_id: consultation } : {}),
      ...(input.note.trim() ? { note: input.note.trim() } : {}),
      lines: input.lines.map((l) => ({ catalog_item_id: Number(l.catalogItemId), quantity: l.quantity })),
    });
    return actOrderFromApi(rec(res.data));
  },

  cancel: async (input: { orderId: string; reason: string }): Promise<ActOrderView> => {
    const res = await healthClient.post<Row>(`/act-orders/${encodeURIComponent(input.orderId)}/cancel`, { reason: input.reason });
    return actOrderFromApi(rec(res.data));
  },
};
