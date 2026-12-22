import { FileSpreadsheet, FileText } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { decimalsOf } from '@/core/money/money';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { PDF_MIME, XLSX_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { civilDay } from '../structure/periods';
import { resultBlocks, resultTable, type ResultLabels } from './result-doc';
import type { CurrencyResult } from './result-rules';
import { useActivityDocs } from './use-activity-docs';
import { useServiceResult } from './use-activity';

const monthStart = (): string => `${civilDay(new Date()).slice(0, 8)}01`;

/** Tableau d'une devise : une unité cumule ses sous-unités ; les chiffres négatifs (résultat net) sont signalés en rouge. */
export function ResultTables({ currencies, labels }: { currencies: readonly CurrencyResult[]; labels: ResultLabels }) {
  return (
    <>
      {currencies.map((c) => {
        const table = resultTable(c, labels);
        return (
          <section key={c.currency} className="overflow-auto">
            <h3 className="mb-1 text-sm font-semibold">{labels.currency(c.currency)}</h3>
            <table className="w-full text-sm">
              <caption className="sr-only">{labels.title} — {c.currency}</caption>
              <thead className="text-muted-foreground"><tr>{table.head.map((h, i) => <th key={h + i} scope="col" className={`p-2 ${table.align[i] === 'right' ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className={`border-t border-border ${table.totalRows.includes(i) ? 'bg-surface font-semibold' : ''}`}>
                    {r.map((cell, j) => <td key={j} className={`p-2 ${table.align[j] === 'right' ? 'text-end tabular-nums' : ''} ${j === 4 && cell.trim().startsWith('-') ? 'text-danger-ink' : ''}`}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </>
  );
}

/** Résultat par service : recettes (facturé, encaissé) moins dépenses validées, par unité de la structure. */
export function ResultPanel() {
  const { t } = useTranslation('activity');
  const docs = useActivityDocs();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => civilDay(new Date()));
  const result = useServiceResult(from, to);
  const bad = from > to;
  const data = result.data;
  const labels = docs.resultLabels(from, to);
  const file = t('result.file');
  const pdf = (): void => { if (data) downloadBytes(safeFilename(file, 'pdf', to), buildDocumentPdf(resultBlocks(data, labels), docs.meta(labels.title, labels.title, true)), PDF_MIME); };
  const xlsx = (): void => {
    if (!data) return;
    const sheet: (string | number)[][] = [[labels.title], [labels.period], []];
    for (const c of data.currencies) {
      const major = (n: number): number => n / 10 ** decimalsOf(c.currency);
      sheet.push([labels.currency(c.currency)], [...labels.headers]);
      for (const r of c.rows) sheet.push([`${'   '.repeat(r.depth)}${r.name}`, major(r.invoiced), major(r.collected), major(r.expenses), major(r.net)]);
      if (c.none.invoiced !== 0 || c.none.collected !== 0 || c.none.expenses !== 0) sheet.push([labels.none, major(c.none.invoiced), major(c.none.collected), major(c.none.expenses), major(c.none.net)]);
      sheet.push([labels.grandTotal, major(c.grand.invoiced), major(c.grand.collected), major(c.grand.expenses), major(c.grand.net)], []);
    }
    downloadBytes(safeFilename(file, 'xlsx', to), buildXlsx(labels.title, sheet), XLSX_MIME);
  };
  const empty = !data || data.currencies.length === 0;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('result.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</FormField>
        <FormField label={t('to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}</FormField>
        <div className="ms-auto flex gap-2">
          <Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={pdf} disabled={empty || bad}>{t('pdf')}</Button>
          <Button variant="outline" leftIcon={<FileSpreadsheet className="size-4" />} onClick={xlsx} disabled={empty || bad}>{t('excel')}</Button>
        </div>
      </div>
      {bad && <p role="alert" className="text-sm text-danger-ink">{t('badPeriod')}</p>}
      {data && data.pendingExpenses > 0 && <p role="note" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-ink">{labels.pending(data.pendingExpenses)}</p>}
      <Card>
        {data && data.currencies.length > 0 ? (
          <div className="space-y-6 p-3"><ResultTables currencies={data.currencies} labels={labels} /></div>
        ) : <p className="p-6 text-center text-sm text-muted-foreground">{result.isPending ? t('loading') : t('result.empty')}</p>}
      </Card>
      <p className="text-xs text-muted-foreground">{t('result.basis')}</p>
    </div>
  );
}
