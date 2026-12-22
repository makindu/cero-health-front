import { CLOSURE_SCHEMA, type MonthClosure, type SectionData } from './closure-ref';

const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * Met un enregistrement de clôture au format courant, à la lecture : l'enregistrement d'origine n'est jamais modifié.
 * - format courant (`sections`) : relu tel quel (les parties inconnues sont conservées) ;
 * - format v1 (champs `movements`, `result`, `summary`) : converti en parties ;
 * - enregistrement illisible : renvoie null (ignoré, jamais d'erreur à l'écran).
 */
export function normalizeClosure(raw: unknown): MonthClosure | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string' || typeof r.month !== 'string') return null;
  const head = {
    id: r.id, month: r.month, closedAt: typeof r.closedAt === 'string' ? r.closedAt : '', closedBy: typeof r.closedBy === 'string' ? r.closedBy : '',
    closedById: typeof r.closedById === 'string' ? r.closedById : '', ...(typeof r.note === 'string' && r.note !== '' ? { note: r.note } : {}),
  };
  const stored = rec(r.sections);
  if (stored) {
    const sections: Record<string, SectionData> = {};
    for (const [id, s] of Object.entries(stored)) { const x = rec(s); if (x && typeof x.v === 'number') sections[id] = { v: x.v, data: x.data }; }
    return { ...head, schema: typeof r.schema === 'number' ? r.schema : CLOSURE_SCHEMA, sections };
  }
  const sections: Record<string, SectionData> = {};
  const movements = rec(r.movements);
  if (movements) {
    sections.movementsDetail = { v: 1, data: movements };
    if (movements.totals) sections.patientTotals = { v: 1, data: movements.totals };
  }
  const result = rec(r.result);
  if (result) {
    sections.resultByService = { v: 1, data: result };
    if (Array.isArray(result.currencies)) sections.keyFigures = { v: 1, data: result.currencies.map((c) => ({ currency: rec(c)?.currency, grand: rec(c)?.grand })) };
  }
  const summary = rec(r.summary);
  if (summary) for (const [from, to] of [['expensesByCategory', 'expensesByCategory'], ['supply', 'supply'], ['consumption', 'consumption']] as const) if (summary[from] !== undefined) sections[to] = { v: 1, data: summary[from] };
  return { ...head, schema: 1, sections };
}
