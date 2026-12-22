import { FileSpreadsheet, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { decimalsOf } from '@/core/money/money';
import { PDF_MIME, XLSX_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { buildXlsx } from '../_shared/export/xlsx';
import { STOCK_CURRENCY } from './cost-input';
import { purchaseBlocks, purchaseRegister, purchaseTable } from './store-reports';
import type { StoreOverview } from './store-service';
import { todayIso } from './StockDialogs';
import { useStoreDocs } from './use-store-docs';
import { useItemChoices, useMovements } from './use-stores';

const monthStart = (): string => `${todayIso().slice(0, 8)}01`;

/** Registre des achats : toutes les entrées de stock de la période, avec fournisseur, prix unitaire, total et total par mois. */
export function PurchasesPanel({ overview, storeId, onStore }: { overview: StoreOverview[]; storeId: string; onStore: (id: string) => void }) {
  const { t } = useTranslation('stores');
  const docs = useStoreDocs();
  const moves = useMovements(storeId);
  const items = useItemChoices();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIso);
  const store = overview.find((o) => o.store.id === storeId)?.store;
  const rows = useMemo(() => purchaseRegister(moves.data ?? [], items.data ?? [], from, to), [moves.data, items.data, from, to]);
  const labels = docs.purchaseLabels(store?.name ?? '', from, to);
  const table = purchaseTable(rows, labels);
  const bad = from > to;
  const file = `${t('doc.purchasesFile')}-${store?.code ?? ''}`;
  const pdf = (): void => downloadBytes(safeFilename(file, 'pdf', to), buildDocumentPdf(purchaseBlocks(rows, labels), docs.meta(labels.title, `${labels.title} ${store?.code ?? ''}`)), PDF_MIME);
  const xlsx = (): void => {
    const major = (n: number | undefined): number | string => (n === undefined ? '' : n / 10 ** decimalsOf(STOCK_CURRENCY));
    const body = rows.map((r) => [r.day, r.supplier, r.label, r.quantity, r.unit, major(r.unitPrice), major(r.total)]);
    downloadBytes(safeFilename(file, 'xlsx', to), buildXlsx(labels.title, [[labels.title], [labels.store, labels.period], [], [...labels.headers.slice(0, 4), t('field.unit'), ...labels.headers.slice(4)], ...body]), XLSX_MIME);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('purchases.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('field.store')}>
          {(c) => <Select {...c} value={storeId} onChange={(e) => onStore(e.target.value)}>{overview.filter((o) => o.store.active && o.member).map((o) => <option key={o.store.id} value={o.store.id}>{o.store.name}</option>)}</Select>}
        </FormField>
        <FormField label={t('purchases.from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</FormField>
        <FormField label={t('purchases.to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}</FormField>
        <div className="ms-auto flex gap-2">
          <Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={pdf} disabled={rows.length === 0 || bad}>{t('purchases.pdf')}</Button>
          <Button variant="outline" leftIcon={<FileSpreadsheet className="size-4" />} onClick={xlsx} disabled={rows.length === 0 || bad}>{t('purchases.excel')}</Button>
        </div>
      </div>
      {bad && <p role="alert" className="text-sm text-danger-ink">{t('purchases.badPeriod')}</p>}
      <Card>
        {rows.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">{moves.isPending ? t('admin.loading') : t('purchases.empty')}</p> : (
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
