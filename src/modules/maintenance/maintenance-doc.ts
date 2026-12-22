/** Rapport de maintenance d'une période (PDF et Excel) : interventions par service avec sous-total, puis TOTAL GÉNÉRAL. */
import type { DocBlock } from '../_shared/export/document-model';
import type { MaintenanceReport } from './maintenance-rules';

export interface MaintenanceLabels {
  title: string; period: string; generated: string; empty: string; subtotal: (unit: string, n: number) => string; grandTotal: (n: number) => string;
  headers: readonly string[]; date: (iso: string) => string; kind: (r: { kind: string; kindName: string }) => string; kindCount: (k: { kind: string; name: string }) => string; external: string; byKind: (items: string[]) => string; signature: readonly string[];
}
export interface MaintenanceTable { head: readonly string[]; rows: string[][]; align: ('left' | 'right')[]; widths: number[]; totalRows: number[] }

/** Colonnes : date, service, lieu, équipement, type, intervention, technicien. */
export function maintenanceTable(report: MaintenanceReport, l: MaintenanceLabels): MaintenanceTable {
  const rows: string[][] = [];
  const totalRows: number[] = [];
  for (const g of report.groups) {
    for (const r of g.items) rows.push([l.date(r.day), r.unitName, r.place, r.equipment, l.kind(r), r.intervention, r.external ? `${r.technician} (${l.external})` : r.technician]);
    rows.push(['', l.subtotal(g.unitName, g.items.length), '', '', '', '', '']);
    totalRows.push(rows.length - 1);
  }
  if (report.groups.length > 0) { rows.push(['', l.grandTotal(report.total), '', '', '', '', '']); totalRows.push(rows.length - 1); }
  return { head: l.headers, rows, align: ['left', 'left', 'left', 'left', 'left', 'left', 'left'], widths: [1.1, 1.6, 1.4, 1.6, 1.1, 3, 1.6], totalRows };
}

export function maintenanceBlocks(report: MaintenanceReport, l: MaintenanceLabels): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: 'title', text: l.title }, { kind: 'meta', text: `${l.period} · ${l.generated}` }];
  if (report.total === 0) return [...blocks, { kind: 'note', text: l.empty }];
  const t = maintenanceTable(report, l);
  return [...blocks, { kind: 'table', head: t.head, rows: t.rows, widths: t.widths, align: t.align }, { kind: 'note', text: l.byKind(report.byKind.map((k) => `${l.kindCount(k)} : ${k.count}`)) }, { kind: 'signature', labels: l.signature }];
}
