import { healthClient } from '@/core/api';
import type { Administration } from './care-rules';

/**
 * Soins donnés aux patients ambulatoires sur l'API réelle (/care-administrations). Le serveur n'accepte un soin que si la pharmacie a remis
 * l'ordonnance, et refuse tout total supérieur à la quantité prescrite. La ligne d'ordonnance est repérée par (ordonnance, numéro de ligne).
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});

/** Une prise du serveur → ligne d'historique. Le libellé et l'unité viennent de l'ordonnance (complétés par l'écran). */
export function administrationFromApi(r: Row): Administration {
  const note = text(r.note);
  const isAct = r.kind === 'act';
  return {
    id: `${isAct ? 'act' : 'rx'}-${text(r.id)}`,
    rxId: isAct ? text(r.order_id) : text(r.prescription_id),
    ...(isAct ? { kind: 'act' as const } : {}),
    itemIndex: Math.max(0, (Number(r.line_no) || 1) - 1),
    patientId: text(r.patient_id),
    label: '',
    quantity: Number(r.quantity) || 0,
    givenAt: text(r.given_at),
    givenBy: text(r.given_by),
    ...(note ? { note } : {}),
  };
}

export const careApi = {
  list: async (patientId: string): Promise<Administration[]> => {
    const res = await healthClient.get<Row[]>('/care-administrations', { params: { patient_id: patientId } });
    return (Array.isArray(res.data) ? res.data : []).map((r) => administrationFromApi(rec(r)));
  },

  give: async (input: { rxId: string; itemIndex: number; quantity: number; note?: string }): Promise<Administration> => {
    const res = await healthClient.post<Row>('/care-administrations', {
      prescription_id: Number(input.rxId), line_no: input.itemIndex + 1, quantity: input.quantity, ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    });
    return administrationFromApi(rec(res.data));
  },

  /** Acte prescrit réalisé : le serveur vérifie le paiement et le plafond de la prescription. */
  giveAct: async (input: { rxId: string; itemIndex: number; quantity: number; note?: string }): Promise<Administration> => {
    const res = await healthClient.post<Row>(`/act-orders/${encodeURIComponent(input.rxId)}/administrations`, {
      line_no: input.itemIndex + 1, quantity: input.quantity, ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    });
    return administrationFromApi(rec(res.data));
  },
};
