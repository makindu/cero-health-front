/** Synthèse d'un mois (règles pures) : dépenses validées par catégorie, approvisionnements et consommation interne. Montants en unités mineures. */
export interface ExpenseForSummary { category: string; currency: string; amountMinor: number; state: 'pending' | 'validated' | 'cancelled'; doneOn: string }
export interface SupplyForSummary {
  created: { at: string }; received?: { at: string; amount: number }; closed?: { at: string; stage: 'rejected' | 'cancelled' };
}
export interface ConsumptionForSummary { day: string; motifName: string; value?: number }

export interface CategoryLine { category: string; amountMinor: number }
export interface MonthSummary {
  expensesByCategory: { currency: string; rows: CategoryLine[]; total: number }[];
  supply: { created: number; received: number; receivedAmount: number; rejected: number; cancelled: number };
  consumption: { count: number; value: number; withoutPrice: number; byMotif: { motif: string; count: number; value: number }[] };
}

/** Jour civil local d'un horodatage ISO. */
const dayOfIso = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function monthSummary(input: { expenses: readonly ExpenseForSummary[]; supplies: readonly SupplyForSummary[]; consumptions: readonly ConsumptionForSummary[]; from: string; to: string }): MonthSummary {
  const { from, to } = input;
  const within = (day: string): boolean => day >= from && day <= to;

  const byCurrency = new Map<string, Map<string, number>>();
  for (const e of input.expenses) {
    if (e.state !== 'validated' || !within(e.doneOn)) continue;
    const cats = byCurrency.get(e.currency) ?? new Map<string, number>();
    cats.set(e.category, (cats.get(e.category) ?? 0) + e.amountMinor);
    byCurrency.set(e.currency, cats);
  }
  const expensesByCategory = [...byCurrency.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, cats]) => {
    const rows = [...cats.entries()].map(([category, amountMinor]) => ({ category, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor || a.category.localeCompare(b.category));
    return { currency, rows, total: rows.reduce((s, r) => s + r.amountMinor, 0) };
  });

  const supply = { created: 0, received: 0, receivedAmount: 0, rejected: 0, cancelled: 0 };
  for (const s of input.supplies) {
    if (within(dayOfIso(s.created.at))) supply.created += 1;
    if (s.received && within(dayOfIso(s.received.at))) { supply.received += 1; supply.receivedAmount += s.received.amount; }
    if (s.closed && within(dayOfIso(s.closed.at))) { if (s.closed.stage === 'rejected') supply.rejected += 1; else supply.cancelled += 1; }
  }

  const motifs = new Map<string, { count: number; value: number }>();
  let withoutPrice = 0;
  for (const c of input.consumptions) {
    if (!within(c.day)) continue;
    const m = motifs.get(c.motifName) ?? { count: 0, value: 0 };
    m.count += 1;
    if (c.value === undefined) withoutPrice += 1; else m.value += c.value;
    motifs.set(c.motifName, m);
  }
  const byMotif = [...motifs.entries()].map(([motif, v]) => ({ motif, ...v })).sort((a, b) => b.value - a.value || a.motif.localeCompare(b.motif));
  const consumption = { count: byMotif.reduce((s, m) => s + m.count, 0), value: byMotif.reduce((s, m) => s + m.value, 0), withoutPrice, byMotif };

  return { expensesByCategory, supply, consumption };
}

export interface MaintenanceForSummary { day: string; unitName: string; kind: string; kindName?: string; cancelled?: unknown }
export interface MaintenanceSummary { total: number; byKind: { kind: string; name: string; count: number }[]; byUnit: { unit: string; count: number }[] }

/** Interventions de maintenance valides (non annulées) du mois : total, par type (propre à l'entreprise) et par service. */
export function maintenanceSummary(records: readonly MaintenanceForSummary[], from: string, to: string): MaintenanceSummary {
  let total = 0;
  const kinds = new Map<string, { kind: string; name: string; count: number }>();
  const units = new Map<string, number>();
  for (const r of records) {
    if (r.cancelled || r.day < from || r.day > to) continue;
    total += 1;
    const k = kinds.get(r.kind) ?? { kind: r.kind, name: r.kindName || r.kind, count: 0 };
    k.count += 1;
    kinds.set(r.kind, k);
    units.set(r.unitName, (units.get(r.unitName) ?? 0) + 1);
  }
  return {
    total,
    byKind: [...kinds.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    byUnit: [...units.entries()].map(([unit, count]) => ({ unit, count })).sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit)),
  };
}
