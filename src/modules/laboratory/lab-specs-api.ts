import { healthClient } from '@/core/api';
import { rangeRowFromApi, rangeRowToWire } from './lab-ranges';
import type { SpecInput, StoredSpec } from './lab-specs-store';

/**
 * Fiches techniques des examens sur l'API réelle : unité, valeurs de référence et composition (examen composé) viennent du catalogue des examens
 * (/lab-tests) ; l'enregistrement passe par /lab-tests/{id}/spec. Le laboratoire saisit tout : rien n'est jamais proposé par le serveur.
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function specFromApi(r: Row): StoredSpec {
  return {
    id: text(r.id),
    itemId: text(r.id),
    unit: text(r.unit),
    low: numOrNull(r.ref_low),
    high: numOrNull(r.ref_high),
    refText: text(r.ref_text),
    components: (Array.isArray(r.components) ? r.components : []).map(text),
    ranges: (Array.isArray(r.ranges) ? (r.ranges as Row[]) : []).map(rangeRowFromApi),
  };
}

export const specsApi = {
  list: async (): Promise<StoredSpec[]> => {
    const res = await healthClient.get<Row[]>('/lab-tests');
    return (Array.isArray(res.data) ? res.data : []).map(specFromApi);
  },

  save: async (input: SpecInput): Promise<StoredSpec> => {
    const res = await healthClient.put<Row>(`/lab-tests/${encodeURIComponent(input.itemId)}/spec`, {
      unit: input.unit.trim() || null,
      low: input.low,
      high: input.high,
      ref_text: input.refText.trim() || null,
      components: input.components.map(Number),
      ...(input.ranges ? { ranges: input.ranges.map(rangeRowToWire) } : {}),
    });
    return specFromApi((res.data ?? {}) as Row);
  },
};
