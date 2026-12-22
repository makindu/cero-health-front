/** Documents du rapport des mouvements (PDF et Excel) : tableau commun à l'écran, au PDF et à l'Excel. */
import type { DocBlock } from '../_shared/export/document-model';
import type { MovementCounts, MovementReport } from './movement-rules';

export interface MovementLabels {
  title: string; period: string; generated: string; empty: string; subtotal: string; grandTotal: string;
  headers: readonly string[];
  periodLabel: (period: string) => string;
  serviceLabel: (service: string) => string;
  number: (n: number) => string;
  signature: readonly string[];
}
export interface MovementTable { head: readonly string[]; rows: string[][]; align: ('left' | 'right')[]; widths: number[]; totalRows: number[] }

const counts = (c: MovementCounts, n: (v: number) => string): string[] => [c.admissions, c.discharges, c.deceased, c.referrals, c.againstAdvice, c.transfersIn, c.transfersOut, c.ambulatory].map(n);

/** Une ligne par période et service, puis le sous-total de chaque service et le TOTAL GÉNÉRAL. */
export function movementTable(report: MovementReport, l: MovementLabels): MovementTable {
  const rows: string[][] = report.rows.map((r) => [l.periodLabel(r.period), l.serviceLabel(r.service), ...counts(r, l.number)]);
  const totalRows: number[] = [];
  if (report.rows.length > 0) {
    for (const s of report.byService) { rows.push([l.subtotal, l.serviceLabel(s.service), ...counts(s.counts, l.number)]); totalRows.push(rows.length - 1); }
    rows.push([l.grandTotal, '', ...counts(report.totals, l.number)]);
    totalRows.push(rows.length - 1);
  }
  return { head: l.headers, rows, align: ['left', 'left', ...Array<'right'>(8).fill('right')], widths: [1.7, 1.9, 1, 1, 1, 1, 1, 1, 1, 1.2], totalRows };
}

export function movementBlocks(report: MovementReport, l: MovementLabels): DocBlock[] {
  const t = movementTable(report, l);
  const blocks: DocBlock[] = [{ kind: 'title', text: l.title }, { kind: 'meta', text: `${l.period} · ${l.generated}` }];
  if (report.rows.length === 0) return [...blocks, { kind: 'note', text: l.empty }];
  return [...blocks, { kind: 'table', head: t.head, rows: t.rows, widths: t.widths, align: t.align }, { kind: 'signature', labels: l.signature }];
}
