import { FileSpreadsheet, FileText, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { decimalsOf } from '@/core/money/money';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { PDF_MIME, XLSX_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { buildXlsx } from '../_shared/export/xlsx';
import { useOrgSnapshot } from '../structure/use-structure';
import { STOCK_CURRENCY } from './cost-input';
import { MotifsAdmin } from './MotifsAdmin';
import { beneficiaryOf, beneficiaryTotalsTable, consumptionBlocks, consumptionTable, motifTotalsTable, type TextTable } from './store-reports';
import { todayIso } from './StockDialogs';
import { useStoreDocs } from './use-store-docs';
import { useConsumptions, useMotifs } from './use-stores';

const monthStart = (): string => `${todayIso().slice(0, 8)}01`;

function Grid({ table, caption }: { table: TextTable; caption: string }) {
  if (table.rows.length === 0) return null;
  return (
    <div className="overflow-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-muted-foreground"><tr>{table.head.map((h, i) => <th key={h + i} scope="col" className={`whitespace-nowrap p-2 ${table.align[i] === 'right' ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i} className={`border-t border-border ${table.totalRows.includes(i) ? 'bg-surface font-semibold' : ''}`}>
              {r.map((cell, j) => <td key={j} className={`p-2 ${table.align[j] === 'right' ? 'whitespace-nowrap text-end tabular-nums' : ''}`}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Consommation interne de la période : soins sans prescription, usage des services, personnel ; valorisée au prix de revient. */
export function ConsumptionPanel() {
  const { t } = useTranslation('stores');
  const docs = useStoreDocs();
  const org = useOrgSnapshot();
  const motifs = useMotifs();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIso);
  const [motifId, setMotifId] = useState('');
  const [configuring, setConfiguring] = useState(false);
  const list = useConsumptions(from, to);
  const unitName = useMemo(() => { const m = new Map((org.data?.units ?? []).map((x) => [x.id, x.name])); return (id: string): string => m.get(id) ?? id; }, [org.data]);
  const rows = useMemo(() => (list.data ?? []).filter((c) => motifId === '' || c.motifId === motifId), [list.data, motifId]);
  const L = docs.consumptionLabels({ from, to }, unitName);
  const bad = from > to;
  const pdf = (): void => downloadBytes(safeFilename(t('doc.consumptionFile'), 'pdf', to), buildDocumentPdf(consumptionBlocks(rows, L), docs.meta(L.title, L.title)), PDF_MIME);
  const xlsx = (): void => {
    const major = (n: number | undefined): number | string => (n === undefined ? '' : n / 10 ** decimalsOf(STOCK_CURRENCY));
    const body = [...rows].sort((a, b) => a.at.localeCompare(b.at)).map((c) => [c.day, c.motifName, beneficiaryOf(c, unitName), c.itemLabel, c.quantity, c.unit, major(c.value)]);
    downloadBytes(safeFilename(t('doc.consumptionFile'), 'xlsx', to), buildXlsx(L.title, [[L.title], [L.period], [], [...L.headers.slice(0, 4), L.headers[4], t('field.unit'), L.headers[5]], ...body]), XLSX_MIME);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('consume.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('purchases.from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</FormField>
        <FormField label={t('purchases.to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}</FormField>
        <FormField label={t('consume.motif')}>
          {(c) => <Select {...c} value={motifId} onChange={(e) => setMotifId(e.target.value)}><option value="">{t('consume.allMotifs')}</option>{(motifs.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}
        </FormField>
        <div className="ms-auto flex flex-wrap gap-2">
          <Can permission={PERMISSIONS.administration.manageSettings}><Button variant="outline" leftIcon={<Settings2 className="size-4" />} onClick={() => setConfiguring(true)}>{t('consume.configure')}</Button></Can>
          <Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={pdf} disabled={rows.length === 0 || bad}>{t('purchases.pdf')}</Button>
          <Button variant="outline" leftIcon={<FileSpreadsheet className="size-4" />} onClick={xlsx} disabled={rows.length === 0 || bad}>{t('purchases.excel')}</Button>
        </div>
      </div>
      {bad && <p role="alert" className="text-sm text-danger-ink">{t('purchases.badPeriod')}</p>}
      {rows.length === 0 ? (
        <Card><p className="p-6 text-center text-sm text-muted-foreground">{list.isPending ? t('admin.loading') : t('consume.empty')}</p></Card>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card><Grid table={motifTotalsTable(rows, L)} caption={L.motifTotals} /></Card>
            <Card><Grid table={beneficiaryTotalsTable(rows, L)} caption={L.beneficiaryTotals[0]} /></Card>
          </div>
          <Card><Grid table={consumptionTable(rows, L)} caption={L.title} /></Card>
        </>
      )}
      {configuring && <MotifsAdmin onClose={() => setConfiguring(false)} />}
    </div>
  );
}
