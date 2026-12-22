/**
 * Les parties d'une clôture. Chaque partie a un identifiant STABLE, une version de sa forme, une façon de calculer ses chiffres (à la clôture
 * seulement) et une façon de les présenter. Ajouter une partie = ajouter une entrée ici : les clôtures déjà faites n'en sont pas touchées.
 * Changer la FORME d'une partie = monter sa version et savoir encore lire l'ancienne dans `render`.
 */
import { movementTable, type MovementLabels } from './movement-doc';
import type { MovementCounts, MovementReport } from './movement-rules';
import { resultTable, type ResultLabels } from './result-doc';
import type { ResultReport } from './result-rules';
import type { MaintenanceSummary, MonthSummary } from './summary-rules';

/** Un tableau d'une partie. `wide` : occupe toute la largeur (tableaux à nombreuses colonnes). */
export interface SectionBlock { heading: string; head: readonly string[]; rows: string[][]; align: ('left' | 'right')[]; widths: number[]; totalRows: number[]; empty?: string; note?: string; wide?: boolean; /** Texte libre (observations). */ text?: string }

export interface SectionLabels {
  indicator: string; value: string; invoiced: string; collected: string; expenses: string; net: string; none: string; unreadable: string;
  patientRows: readonly [string, string, string, string, string, string, string, string];
  category: string; amount: string; total: string; maintenanceKinds: readonly [string, string, string]; supplyRows: readonly [string, string, string, string, string]; motif: string; worth: string; withoutPrice: (n: number) => string;
  money: (minor: number, currency: string) => string; stockCurrency: string; number: (n: number) => string;
  movement: MovementLabels; result: ResultLabels;
}

export interface SectionContext { movements: MovementReport; result: ResultReport; summary: MonthSummary; maintenance: MaintenanceSummary; /** Observations saisies par la personne qui clôture (facultatives). */ observations?: string }
export interface SectionDef { id: string; version: number; compute: (ctx: SectionContext) => unknown; render: (data: unknown, l: SectionLabels, title: string) => SectionBlock[] }

const two = (head: [string, string], rows: string[][], totalRows: number[] = []) => ({ head, rows, align: ['left', 'right'] as ('left' | 'right')[], widths: [3.4, 1.6], totalRows });
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const SECTIONS: readonly SectionDef[] = [
  {
    id: 'keyFigures', version: 1,
    compute: (c) => c.result.currencies.map((x) => ({ currency: x.currency, grand: x.grand })),
    render: (data, l, title) => arr(data).map((item) => {
      const cur = str(obj(item).currency); const g = obj(obj(item).grand);
      return { heading: `${title} (${cur})`, ...two([l.indicator, l.value], [[l.invoiced, l.money(num(g.invoiced), cur)], [l.collected, l.money(num(g.collected), cur)], [l.expenses, l.money(num(g.expenses), cur)], [l.net, l.money(num(g.net), cur)]], [3]) };
    }),
  },
  {
    id: 'patientTotals', version: 1,
    compute: (c) => c.movements.totals satisfies MovementCounts,
    render: (data, l, title) => {
      const t = obj(data);
      const counts = [t.admissions, t.discharges, t.deceased, t.referrals, t.againstAdvice, t.transfersIn, t.transfersOut, t.ambulatory];
      return [{ heading: title, ...two([l.indicator, l.value], l.patientRows.map((label, i) => [label, l.number(num(counts[i]))])) }];
    },
  },
  {
    id: 'expensesByCategory', version: 1,
    compute: (c) => c.summary.expensesByCategory,
    render: (data, l, title) => {
      const list = arr(data);
      if (list.length === 0) return [{ heading: title, ...two([l.category, l.amount], []), empty: l.none }];
      return list.map((item) => {
        const cur = str(obj(item).currency);
        const rows = arr(obj(item).rows).map((r) => [str(obj(r).category) || '—', l.money(num(obj(r).amountMinor), cur)]);
        rows.push([l.total, l.money(num(obj(item).total), cur)]);
        return { heading: `${title} (${cur})`, ...two([l.category, l.amount], rows, [rows.length - 1]) };
      });
    },
  },
  {
    id: 'supply', version: 1,
    compute: (c) => c.summary.supply,
    render: (data, l, title) => {
      const p = obj(data);
      return [{ heading: title, ...two([l.indicator, l.value], [
        [l.supplyRows[0], l.number(num(p.created))], [l.supplyRows[1], l.number(num(p.received))], [l.supplyRows[2], l.money(num(p.receivedAmount), l.stockCurrency)],
        [l.supplyRows[3], l.number(num(p.rejected))], [l.supplyRows[4], l.number(num(p.cancelled))],
      ]) }];
    },
  },
  {
    id: 'consumption', version: 1,
    compute: (c) => c.summary.consumption,
    render: (data, l, title) => {
      const k = obj(data);
      if (num(k.count) === 0) return [{ heading: title, ...two([l.motif, l.worth], []), empty: l.none }];
      const rows = arr(k.byMotif).map((m) => [`${str(obj(m).motif)} (${l.number(num(obj(m).count))})`, l.money(num(obj(m).value), l.stockCurrency)]);
      rows.push([`${l.total} (${l.number(num(k.count))})${num(k.withoutPrice) > 0 ? ` — ${l.withoutPrice(num(k.withoutPrice))}` : ''}`, l.money(num(k.value), l.stockCurrency)]);
      return [{ heading: title, ...two([l.motif, l.worth], rows, [rows.length - 1]) }];
    },
  },
  {
    id: 'movementsDetail', version: 1,
    compute: (c) => c.movements,
    render: (data, l, title) => {
      const report = data as MovementReport;
      if (arr(report.rows).length === 0) return [{ heading: title, head: [], rows: [], align: [], widths: [], totalRows: [], empty: l.movement.empty, wide: true }];
      const t = movementTable(report, l.movement);
      return [{ heading: title, head: t.head, rows: t.rows, align: t.align, widths: t.widths, totalRows: t.totalRows, wide: true }];
    },
  },
  {
    id: 'resultByService', version: 1,
    compute: (c) => c.result,
    render: (data, l, title) => {
      const report = data as ResultReport;
      const list = arr(report.currencies) as ResultReport['currencies'];
      if (list.length === 0) return [{ heading: title, head: [], rows: [], align: [], widths: [], totalRows: [], empty: l.result.empty, wide: true }];
      return list.map((cur, i) => {
        const t = resultTable(cur, l.result);
        return { heading: `${title} — ${l.result.currency(cur.currency)}`, head: t.head, rows: t.rows, align: t.align, widths: t.widths, totalRows: t.totalRows, wide: true, ...(i === list.length - 1 ? { note: l.result.basis } : {}) };
      });
    },
  },
  {
    id: 'maintenance', version: 1,
    compute: (c) => c.maintenance,
    render: (data, l, title) => {
      const m = obj(data);
      if (num(m.total) === 0) return [{ heading: title, ...two([l.indicator, l.value], []), empty: l.none }];
      const builtin: Record<string, string> = { preventive: l.maintenanceKinds[0], corrective: l.maintenanceKinds[1], inspection: l.maintenanceKinds[2] };
      // Types propres à l'entreprise (`byKind`) ; une ancienne forme à trois compteurs fixes reste lisible.
      const kinds = Array.isArray(m.byKind) ? arr(m.byKind).map((k) => [builtin[str(obj(k).kind)] ?? (str(obj(k).name) || str(obj(k).kind)), l.number(num(obj(k).count))])
        : [[l.maintenanceKinds[0], l.number(num(m.preventive))], [l.maintenanceKinds[1], l.number(num(m.corrective))], [l.maintenanceKinds[2], l.number(num(m.inspection))]];
      const rows = [...kinds,
        ...arr(m.byUnit).map((u) => [str(obj(u).unit), l.number(num(obj(u).count))]), [l.total, l.number(num(m.total))]];
      return [{ heading: title, ...two([l.indicator, l.value], rows, [rows.length - 1]) }];
    },
  },
  {
    id: 'observations', version: 1,
    compute: (c) => ({ text: (c.observations ?? '').trim() }),
    render: (data, _l, title) => { const text = str(obj(data).text); return text === '' ? [] : [{ heading: title, head: [], rows: [], align: [], widths: [], totalRows: [], text, wide: true }]; },
  },
];

export const SECTION_IDS: readonly string[] = SECTIONS.map((s) => s.id);

/** Chiffres de toutes les parties connues, calculés une seule fois : à la clôture. */
export function computeSections(ctx: SectionContext): Record<string, { v: number; data: unknown }> {
  return Object.fromEntries(SECTIONS.map((s) => [s.id, { v: s.version, data: s.compute(ctx) }]));
}

/**
 * Tableaux d'une clôture selon le modèle de l'entreprise. Une partie absente de la clôture (faite avant son ajout) est ignorée ; une partie
 * dont la forme est plus récente que ce que ce produit sait lire, ou illisible, est signalée sans empêcher d'afficher le reste.
 */
export function closureSections(
  closure: { sections: Record<string, { v: number; data: unknown }> },
  template: { sections: readonly { id: string; enabled: boolean; title?: string }[] },
  titleOf: (id: string) => string, l: SectionLabels,
): SectionBlock[] {
  const out: SectionBlock[] = [];
  for (const t of template.sections) {
    if (!t.enabled) continue;
    const def = SECTIONS.find((s) => s.id === t.id);
    const stored = closure.sections[t.id];
    if (!def || !stored) continue;
    const title = t.title ?? titleOf(t.id);
    if (stored.v > def.version) { out.push({ heading: title, head: [], rows: [], align: [], widths: [], totalRows: [], empty: l.unreadable }); continue; }
    try { out.push(...def.render(stored.data, l, title)); } catch { out.push({ heading: title, head: [], rows: [], align: [], widths: [], totalRows: [], empty: l.unreadable }); }
  }
  return out;
}

/** Dépenses encore « à valider » au moment de la clôture (0 si la partie est absente). */
export const pendingExpensesOf = (closure: { sections: Record<string, { v: number; data: unknown }> }): number => num(obj(closure.sections.resultByService?.data).pendingExpenses);
