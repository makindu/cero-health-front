import { FileSpreadsheet, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { PDF_MIME, XLSX_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { civilDay } from '../structure/periods';
import { movementBlocks, movementTable } from './movement-doc';
import { movementReport, SERVICE_ORDER, type Granularity } from './movement-rules';
import { useActivityDocs } from './use-activity-docs';
import { useMovementEvents } from './use-activity';

const monthStart = (): string => `${civilDay(new Date()).slice(0, 8)}01`;

/** Mouvements des malades par service : entrées, sorties, transferts, ambulatoires ; par jour, par semaine ou par mois. */
export function MovementsPanel() {
  const { t } = useTranslation('activity');
  const docs = useActivityDocs();
  const events = useMovementEvents();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => civilDay(new Date()));
  const [granularity, setGranularity] = useState<Granularity>('day');
  const bad = from > to;
  const report = useMemo(() => movementReport(events.data ?? [], from, to, granularity, SERVICE_ORDER), [events.data, from, to, granularity]);
  const labels = docs.movementLabels(from, to, granularity);
  const table = movementTable(report, labels);
  const file = t('movements.file');
  const pdf = (): void => downloadBytes(safeFilename(file, 'pdf', to), buildDocumentPdf(movementBlocks(report, labels), docs.meta(labels.title, labels.title, true)), PDF_MIME);
  const xlsx = (): void => downloadBytes(safeFilename(file, 'xlsx', to), buildXlsx(labels.title, [[labels.title], [labels.period], [], [...table.head], ...table.rows]), XLSX_MIME);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('movements.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</FormField>
        <FormField label={t('to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}</FormField>
        <div className="flex gap-2" role="group" aria-label={t('granularity.label')}>
          {(['day', 'week', 'month'] as const).map((g) => <Button key={g} size="sm" variant={granularity === g ? 'primary' : 'outline'} aria-pressed={granularity === g} onClick={() => setGranularity(g)}>{t(`granularity.${g}`)}</Button>)}
        </div>
        <div className="ms-auto flex gap-2">
          <Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={pdf} disabled={report.rows.length === 0 || bad}>{t('pdf')}</Button>
          <Button variant="outline" leftIcon={<FileSpreadsheet className="size-4" />} onClick={xlsx} disabled={report.rows.length === 0 || bad}>{t('excel')}</Button>
        </div>
      </div>
      {bad && <p role="alert" className="text-sm text-danger-ink">{t('badPeriod')}</p>}
      <Card>
        {report.rows.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">{events.isPending ? t('loading') : t('movements.empty')}</p> : (
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{labels.title}</caption>
              <thead className="text-muted-foreground"><tr>{table.head.map((h, i) => <th key={h + i} scope="col" className={`p-2 ${table.align[i] === 'right' ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className={`border-t border-border ${table.totalRows.includes(i) ? 'bg-surface font-semibold' : ''}`}>
                    {r.map((cell, j) => <td key={j} className={`p-2 ${table.align[j] === 'right' ? 'text-end tabular-nums' : ''}`}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
