import { healthClient } from '@/core/api';
import { normalizeClosure } from './closure-normalize';
import type { MonthClosure } from './closure-ref';
import { resolveTemplate, type ClosureTemplate } from './closure-template';
import { SECTION_IDS } from './closure-sections';
import { emptyCounts, type Granularity, type MovementCounts, type MovementReport } from './movement-rules';
import type { CurrencyResult, Money, ResultReport } from './result-rules';

/**
 * Activité et clôtures mensuelles sur l'API HEALTH (lot C). Les réponses reprennent les clés de la démo : les écrans et les exports sont les mêmes.
 * « Service » = service de soins de l'API. Montants en unités mineures.
 */
type Row = Record<string, unknown>;
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

export function countsFrom(r: Row): MovementCounts {
  const z = emptyCounts();
  return (Object.keys(z) as (keyof MovementCounts)[]).reduce((o, k) => ({ ...o, [k]: num(r[k]) }), z);
}

export function movementReportFrom(d: Row): MovementReport {
  return {
    rows: rows(d.rows).map((r) => ({ period: text(r.period), service: text(r.service), ...countsFrom(r) })),
    totals: countsFrom(rec(d.totals)),
    byService: rows(d.byService).map((s) => ({ service: text(s.service), counts: countsFrom(rec(s.counts)) })),
  };
}

const money = (r: Row): Money => ({ invoiced: num(r.invoiced), collected: num(r.collected), expenses: num(r.expenses), net: num(r.net) });

export function resultReportFrom(d: Row): ResultReport {
  const currencies: CurrencyResult[] = rows(d.currencies).map((c) => ({
    currency: text(c.currency),
    rows: rows(c.rows).map((r) => ({ unitId: text(r.unitId), name: text(r.name), code: text(r.code), depth: num(r.depth), ...money(r) })),
    none: money(rec(c.none)), grand: money(rec(c.grand)),
  }));
  return { currencies, pendingExpenses: num(d.pendingExpenses) };
}

/** Clôture de l'API → format de l'écran (les identifiants numériques deviennent du texte ; les parties inconnues sont conservées). */
export function closureFrom(raw: unknown): MonthClosure | null {
  const r = rec(raw);
  return normalizeClosure({ ...r, id: text(r.id), month: text(r.month), closedAt: text(r.closedAt), closedBy: text(r.closedBy), closedById: text(r.closedById), note: r.note ? text(r.note) : undefined });
}

export const activityApi = {
  movements: async (q: { from: string; to: string; granularity: Granularity }): Promise<MovementReport> =>
    movementReportFrom(rec((await healthClient.get<Row>('/activity/movements', { params: q })).data)),
  result: async (q: { from: string; to: string }): Promise<ResultReport> => resultReportFrom(rec((await healthClient.get<Row>('/activity/result', { params: q })).data)),
};

export const closuresApi = {
  async list(): Promise<MonthClosure[]> {
    const res = await healthClient.get<unknown[]>('/month-closures');
    return (Array.isArray(res.data) ? res.data : []).map(closureFrom).filter((c): c is MonthClosure => c !== null).sort((a, b) => b.month.localeCompare(a.month));
  },
  preview: async (month: string): Promise<MonthClosure> => {
    const c = closureFrom((await healthClient.get<Row>('/month-closures/preview', { params: { month } })).data);
    if (!c) throw new Error('activity.unreadable');
    return c;
  },
  close: async (input: { month: string; note?: string }): Promise<MonthClosure> => {
    const res = await healthClient.post<Row>('/month-closures', { month: input.month, ...(input.note?.trim() ? { note: input.note.trim() } : {}) }, { headers: { 'Idempotency-Key': globalThis.crypto.randomUUID() } });
    const c = closureFrom(res.data);
    if (!c) throw new Error('activity.unreadable');
    return c;
  },
};

/** Modèle de présentation de la clôture : réglage de l'établissement, côté serveur. */
export const templateApi = {
  read: async (): Promise<ClosureTemplate> => resolveTemplate((await healthClient.get<Row>('/closure-template')).data, SECTION_IDS),
  save: async (t: ClosureTemplate): Promise<ClosureTemplate> =>
    resolveTemplate((await healthClient.put<Row>('/closure-template', { sections: t.sections.map((s) => ({ id: s.id, enabled: s.enabled, ...(s.title ? { title: s.title } : {}) })) })).data, SECTION_IDS),
  reset: async (): Promise<ClosureTemplate> => resolveTemplate((await healthClient.delete<Row>('/closure-template')).data, SECTION_IDS),
};
