/** Documents du résultat par service (PDF et Excel) : le même tableau à l'écran, en PDF et en Excel. */
import type { DocBlock } from '../_shared/export/document-model';
import type { CurrencyResult, Money, ResultReport } from './result-rules';

export interface ResultLabels {
  title: string; period: string; generated: string; empty: string; none: string; grandTotal: string; headers: readonly string[]; currency: (code: string) => string;
  money: (minor: number, currency: string) => string; pending: (count: number) => string; basis: string; signature: readonly string[];
}
export interface ResultTable { head: readonly string[]; rows: string[][]; align: ('left' | 'right')[]; widths: number[]; totalRows: number[] }

const cells = (m: Money, currency: string, l: ResultLabels): string[] => [l.money(m.invoiced, currency), l.money(m.collected, currency), l.money(m.expenses, currency), l.money(m.net, currency)];

/** Une ligne par unité (indentée selon sa place dans la structure, cumul des sous-unités), « non réparti » s'il y en a, puis le TOTAL GÉNÉRAL. */
export function resultTable(c: CurrencyResult, l: ResultLabels): ResultTable {
  const indent = (depth: number): string => '\u00a0\u00a0\u00a0'.repeat(depth);
  const rows = c.rows.map((r) => [`${indent(r.depth)}${r.name}`, ...cells(r, c.currency, l)]);
  const totalRows: number[] = [];
  if (c.none.invoiced !== 0 || c.none.collected !== 0 || c.none.expenses !== 0) rows.push([l.none, ...cells(c.none, c.currency, l)]);
  rows.push([l.grandTotal, ...cells(c.grand, c.currency, l)]);
  totalRows.push(rows.length - 1);
  return { head: l.headers, rows, align: ['left', 'right', 'right', 'right', 'right'], widths: [3.2, 1.6, 1.6, 1.6, 1.6], totalRows };
}

export function resultBlocks(report: ResultReport, l: ResultLabels): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: 'title', text: l.title }, { kind: 'meta', text: `${l.period} · ${l.generated}` }];
  if (report.currencies.length === 0) return [...blocks, { kind: 'note', text: l.empty }];
  for (const c of report.currencies) {
    const t = resultTable(c, l);
    blocks.push({ kind: 'heading', text: l.currency(c.currency) }, { kind: 'table', head: t.head, rows: t.rows, widths: t.widths, align: t.align });
  }
  blocks.push({ kind: 'note', text: l.basis });
  if (report.pendingExpenses > 0) blocks.push({ kind: 'note', text: l.pending(report.pendingExpenses) });
  blocks.push({ kind: 'signature', labels: l.signature });
  return blocks;
}
