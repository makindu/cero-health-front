/**
 * Documents du magasin (règles pures) : fiche de stock imprimable et registre des achats.
 * Les montants sont des entiers en unités mineures d'une seule devise ; ils ne sont jamais convertis.
 */
import type { DocBlock } from '../_shared/export/document-model';
import type { CardRow, Consumption, MoveKind, StoreMovement } from './store-rules';

/** Prix unitaire (par unité de base) d'un mouvement valorisé ; absent si la valeur est inconnue. */
export const unitPriceOf = (m: Pick<StoreMovement, 'delta' | 'value'>): number | undefined => (m.value === undefined || m.delta === 0 ? undefined : Math.abs(m.value) / Math.abs(m.delta));

/** Jour local (AAAA-MM-JJ) d'un instant ISO. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface PurchaseRow { id: string; day: string; supplier: string; itemId: string; label: string; unit: string; quantity: number; unitPrice?: number; total?: number; ref?: string }
export interface PurchaseItem { id: string; label: string; unit: string }

/** Registre des achats : les entrées de la période (bornes comprises), dans l'ordre du temps, avec fournisseur, prix unitaire et total. */
export function purchaseRegister(movements: readonly StoreMovement[], items: readonly PurchaseItem[], from: string, to: string): PurchaseRow[] {
  return movements
    .filter((m) => m.kind === 'receive' && m.delta > 0)
    .map((m) => ({ m, day: localDay(m.at) }))
    .filter(({ day }) => day >= from && day <= to)
    .sort((a, b) => a.m.at.localeCompare(b.m.at) || a.m.id.localeCompare(b.m.id))
    .map(({ m, day }): PurchaseRow => {
      const item = items.find((i) => i.id === m.itemId);
      const price = unitPriceOf(m);
      return { id: m.id, day, supplier: m.supplierName ?? '', itemId: m.itemId, label: item?.label ?? m.itemId, unit: item?.unit ?? '', quantity: m.delta, ...(price !== undefined ? { unitPrice: price } : {}), ...(m.value !== undefined ? { total: m.value } : {}), ...(m.ref ? { ref: m.ref } : {}) };
    });
}

export interface MonthTotal { month: string; count: number; total: number; unknown: number }
/** Totaux par mois (AAAA-MM) : montant des lignes valorisées et nombre de lignes sans prix. */
export function monthlyTotals(rows: readonly PurchaseRow[]): MonthTotal[] {
  const by = new Map<string, MonthTotal>();
  for (const r of rows) {
    const month = r.day.slice(0, 7);
    const cur = by.get(month) ?? { month, count: 0, total: 0, unknown: 0 };
    cur.count += 1;
    if (r.total === undefined) cur.unknown += 1; else cur.total += r.total;
    by.set(month, cur);
  }
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export interface TableLabels {
  money: (minor: number) => string;
  number: (n: number) => string;
  date: (iso: string) => string;
  /** « — » : valeur inconnue (jamais un faux zéro). */
  unknown: string;
}
export interface PurchaseLabels extends TableLabels {
  title: string; store: string; period: string; generated: string; headers: readonly [string, string, string, string, string, string];
  monthTotal: (month: string) => string; grandTotal: string; withoutPrice: (count: number) => string; empty: string; signature: readonly string[];
}
export interface TextTable { head: readonly string[]; rows: string[][]; align: ('left' | 'right')[]; widths: number[]; /** Indices des lignes de totaux (mises en évidence à l'écran). */ totalRows: number[] }

/** Tableau du registre : lignes d'achat, puis le total du mois après chaque mois, puis le total général. */
export function purchaseTable(rows: readonly PurchaseRow[], L: PurchaseLabels): TextTable {
  const out: string[][] = [];
  const totalRows: number[] = [];
  const money = (n: number | undefined): string => (n === undefined ? L.unknown : L.money(Math.round(n)));
  const months = monthlyTotals(rows);
  for (const mt of months) {
    for (const r of rows.filter((x) => x.day.startsWith(mt.month))) out.push([L.date(r.day), r.supplier || L.unknown, `${r.label}${r.ref ? ` (${r.ref})` : ''}`, `${L.number(r.quantity)} ${r.unit}`.trim(), money(r.unitPrice), money(r.total)]);
    totalRows.push(out.length);
    out.push(['', '', L.monthTotal(mt.month), '', '', `${L.money(mt.total)}${mt.unknown > 0 ? ` (${L.withoutPrice(mt.unknown)})` : ''}`]);
  }
  if (months.length > 1) {
    totalRows.push(out.length);
    out.push(['', '', L.grandTotal, '', '', L.money(months.reduce((s, m) => s + m.total, 0))]);
  }
  return { head: L.headers, rows: out, align: ['left', 'left', 'left', 'right', 'right', 'right'], widths: [12, 20, 34, 12, 10, 12], totalRows };
}

export function purchaseBlocks(rows: readonly PurchaseRow[], L: PurchaseLabels): DocBlock[] {
  const t = purchaseTable(rows, L);
  return [
    { kind: 'title', text: L.title },
    { kind: 'meta', text: `${L.store} · ${L.period}` },
    ...(rows.length === 0 ? [{ kind: 'note', text: L.empty } as DocBlock] : [{ kind: 'table', head: t.head, rows: t.rows, widths: t.widths, align: t.align } as DocBlock]),
    { kind: 'meta', text: L.generated },
    { kind: 'signature', labels: L.signature },
  ];
}

export interface CardLabels extends TableLabels {
  title: string; generated: string; kind: (k: MoveKind) => string;
  facts: { item: string; store: string; location: string; pack: string; alarm: string; max: string };
  headers: readonly [string, string, string, string, string, string, string, string]; none: string; signature: readonly string[];
}
export interface CardInput { itemLabel: string; itemCode: string; storeName: string; location?: string | undefined; alarm?: number | undefined; max?: number | undefined; unit: string; rows: readonly CardRow[]; expiries: Readonly<Record<string, string | null>> }

/** Tableau de la fiche de stock : date, origine / destination, péremption, entrée, sortie, reste, prix unitaire, valeur. */
export function cardTable(input: CardInput, L: CardLabels): TextTable {
  const rows = input.rows.map(({ movement: m, balance }): string[] => {
    const exp = input.expiries[m.lotId];
    const price = unitPriceOf(m);
    return [
      L.date(m.at), [L.kind(m.kind), m.supplierName, m.ref, m.reason].filter(Boolean).join(' · '), exp ? L.date(exp) : '—',
      m.delta > 0 ? L.number(m.delta) : '', m.delta < 0 ? L.number(-m.delta) : '', L.number(balance),
      price === undefined ? '' : L.money(Math.round(price)), m.value === undefined ? '' : L.money(Math.abs(m.value)),
    ];
  });
  return { head: L.headers, rows, align: ['left', 'left', 'left', 'right', 'right', 'right', 'right', 'right'], widths: [11, 34, 11, 8, 8, 8, 9, 11], totalRows: [] };
}

export function cardBlocks(input: CardInput, L: CardLabels): DocBlock[] {
  const t = cardTable(input, L);
  const lvl = (n: number | undefined): string => (n === undefined ? L.none : L.number(n));
  return [
    { kind: 'title', text: L.title },
    { kind: 'facts', rows: [
      { label: L.facts.item, value: `${input.itemLabel}${input.itemCode ? ` (${input.itemCode})` : ''}` },
      { label: L.facts.store, value: input.storeName },
      { label: L.facts.location, value: input.location || L.none },
      { label: L.facts.pack, value: input.unit || L.none },
      { label: L.facts.alarm, value: lvl(input.alarm) },
      { label: L.facts.max, value: lvl(input.max) },
    ] },
    { kind: 'table', head: t.head, rows: t.rows, widths: t.widths, align: t.align },
    { kind: 'meta', text: L.generated },
    { kind: 'signature', labels: L.signature },
  ];
}

/* ───────────── Consommation interne ───────────── */
export interface ConsumptionLabels extends TableLabels {
  title: string; period: string; generated: string; unitName: (id: string) => string; withoutPrice: (n: number) => string; empty: string; total: string;
  headers: readonly [string, string, string, string, string, string]; motifTotals: string; beneficiaryTotals: readonly [string, string, string]; signature: readonly string[];
}
export interface Total { key: string; label: string; count: number; value: number; unknown: number }

/** Bénéficiaire d'une consommation : le patient, l'agent ou le service ; vide pour un usage sans bénéficiaire. */
export const beneficiaryOf = (c: Consumption, unitName: (id: string) => string): string => c.patientName ?? c.staffName ?? (c.unitId ? unitName(c.unitId) : '');

/** Totaux par motif ou par bénéficiaire : valeur des lignes valorisées, lignes sans prix comptées à part. */
export function consumptionTotals(rows: readonly Consumption[], by: 'motif' | 'beneficiary', unitName: (id: string) => string): Total[] {
  const out = new Map<string, Total>();
  for (const c of rows) {
    const label = by === 'motif' ? c.motifName : beneficiaryOf(c, unitName);
    if (label === '') continue;
    const key = by === 'motif' ? c.motifId : `${c.patientId ?? c.staffId ?? c.unitId ?? ''}`;
    const cur = out.get(key) ?? { key, label, count: 0, value: 0, unknown: 0 };
    cur.count += 1;
    if (c.value === undefined) cur.unknown += 1; else cur.value += c.value;
    out.set(key, cur);
  }
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const valueCell = (t: Total, L: ConsumptionLabels): string => `${L.money(t.value)}${t.unknown > 0 ? ` (${L.withoutPrice(t.unknown)})` : ''}`;

/** Détail : date, motif, bénéficiaire, article, quantité, valeur au prix de revient ; total en dernière ligne. */
export function consumptionTable(rows: readonly Consumption[], L: ConsumptionLabels): TextTable {
  const body = [...rows].sort((a, b) => a.at.localeCompare(b.at)).map((c): string[] => [L.date(c.day), c.motifName, beneficiaryOf(c, L.unitName) || L.unknown, c.itemLabel, `${L.number(c.quantity)} ${c.unit}`.trim(), c.value === undefined ? L.unknown : L.money(c.value)]);
  const all = rows.reduce((s, c) => ({ count: s.count + 1, value: s.value + (c.value ?? 0), unknown: s.unknown + (c.value === undefined ? 1 : 0) }), { count: 0, value: 0, unknown: 0 });
  const totalRows = rows.length > 0 ? [body.length] : [];
  if (rows.length > 0) body.push(['', '', '', L.total, '', valueCell({ key: '', label: '', ...all }, L)]);
  return { head: L.headers, rows: body, align: ['left', 'left', 'left', 'left', 'right', 'right'], widths: [11, 20, 22, 26, 11, 14], totalRows };
}

function totalsTable(totals: readonly Total[], head: readonly [string, string, string], L: ConsumptionLabels): TextTable {
  return { head, rows: totals.map((t) => [t.label, String(t.count), valueCell(t, L)]), align: ['left', 'right', 'right'], widths: [40, 10, 24], totalRows: [] };
}
export const motifTotalsTable = (rows: readonly Consumption[], L: ConsumptionLabels): TextTable => totalsTable(consumptionTotals(rows, 'motif', L.unitName), [L.motifTotals, L.beneficiaryTotals[1], L.headers[5]], L);
export const beneficiaryTotalsTable = (rows: readonly Consumption[], L: ConsumptionLabels): TextTable => totalsTable(consumptionTotals(rows, 'beneficiary', L.unitName), L.beneficiaryTotals, L);

export function consumptionBlocks(rows: readonly Consumption[], L: ConsumptionLabels): DocBlock[] {
  if (rows.length === 0) return [{ kind: 'title', text: L.title }, { kind: 'meta', text: L.period }, { kind: 'note', text: L.empty }];
  const m = motifTotalsTable(rows, L);
  const b = beneficiaryTotalsTable(rows, L);
  const d = consumptionTable(rows, L);
  return [
    { kind: 'title', text: L.title },
    { kind: 'meta', text: L.period },
    { kind: 'heading', text: L.motifTotals },
    { kind: 'table', head: m.head, rows: m.rows, widths: m.widths, align: m.align },
    ...(b.rows.length > 0 ? [{ kind: 'heading', text: L.beneficiaryTotals[0] } as DocBlock, { kind: 'table', head: b.head, rows: b.rows, widths: b.widths, align: b.align } as DocBlock] : []),
    { kind: 'heading', text: L.title },
    { kind: 'table', head: d.head, rows: d.rows, widths: d.widths, align: d.align },
    { kind: 'meta', text: L.generated },
    { kind: 'signature', labels: L.signature },
  ];
}
