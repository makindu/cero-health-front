import { FileSpreadsheet, FileText, Pencil, Plus, Wrench, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { SearchInput } from '@/components/forms/search-input';
import { PageHeader } from '@/components/layout/page-header';
import { Pagination } from '@/components/tables/pagination';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { PDF_MIME, XLSX_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { LocalOnly } from '../finance/LocalOnly';
import { civilDay } from '../structure/periods';
import { CancelMaintenanceDialog, MaintenanceDialog } from './MaintenanceDialogs';
import { maintenanceBlocks, maintenanceTable } from './maintenance-doc';
import { maintenanceReport, type MaintenanceRecord } from './maintenance-rules';
import { MAINTENANCE_AVAILABLE, useMaintenanceList, useMaintenanceUnits } from './use-maintenance';
import { useMaintenanceDocs } from './use-maintenance-docs';

const PER_PAGE = 10;
const kindTone = (kind: string): 'info' | 'warning' | 'neutral' => (kind === 'preventive' ? 'info' : kind === 'corrective' ? 'warning' : 'neutral');
const norm = (v: string): string => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const monthStart = (): string => `${civilDay(new Date()).slice(0, 8)}01`;

export default function MaintenancePage() {
  const { t } = useTranslation('maintenance');
  if (!MAINTENANCE_AVAILABLE) return <LocalOnly title={t('title')} />;
  return <MaintenanceScreen />;
}

function MaintenanceScreen() {
  const { t } = useTranslation('maintenance');
  const f = useFormatters();
  const docs = useMaintenanceDocs();
  const list = useMaintenanceList();
  const units = useMaintenanceUnits();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => civilDay(new Date()));
  const [unitId, setUnitId] = useState('');
  const [search, setSearch] = useState('');
  const [showCancelled, setShowCancelled] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<MaintenanceRecord | 'new' | null>(null);
  const [cancelling, setCancelling] = useState<MaintenanceRecord | null>(null);
  const bad = from > to;
  const q = norm(search.trim());
  const found = useMemo(() => (list.data ?? []).filter((r) => r.day >= from && r.day <= to && (unitId === '' || r.unitId === unitId) && (showCancelled || !r.cancelled)
    && (q === '' || norm([r.number, r.unitName, r.place, r.equipment, r.intervention, r.technician].join(' ')).includes(q))), [list.data, from, to, unitId, showCancelled, q]);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const current = Math.min(page, pages);
  const rows = found.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const report = useMemo(() => maintenanceReport(list.data ?? [], from, to, unitId || undefined), [list.data, from, to, unitId]);
  const labels = docs.labels(from, to);
  const reset = (set: (v: string) => void) => (v: string): void => { set(v); setPage(1); };
  const pdf = (): void => downloadBytes(safeFilename(t('report.file'), 'pdf', to), buildDocumentPdf(maintenanceBlocks(report, labels), docs.meta(labels.title)), PDF_MIME);
  const xlsx = (): void => {
    const tbl = maintenanceTable(report, labels);
    downloadBytes(safeFilename(t('report.file'), 'xlsx', to), buildXlsx(labels.title, [[labels.title], [labels.period], [], [...tbl.head], ...tbl.rows]), XLSX_MIME);
  };
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')}
        actions={<Can permission={PERMISSIONS.maintenance.record}><Button leftIcon={<Plus className="size-4" />} disabled={!units.data} onClick={() => setEditing('new')}>{t('form.createOpen')}</Button></Can>} />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <FormField label={t('filter.from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && reset(setFrom)(e.target.value)} />}</FormField>
        <FormField label={t('filter.to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && reset(setTo)(e.target.value)} />}</FormField>
        <FormField label={t('filter.service')}>{(c) => <Select {...c} value={unitId} onChange={(e) => reset(setUnitId)(e.target.value)}><option value="">{t('filter.allServices')}</option>{(units.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</FormField>
        <div className="min-w-56 flex-1 sm:max-w-sm"><SearchInput label={t('search.label')} placeholder={t('search.placeholder')} value={search} onChange={reset(setSearch)} /></div>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={showCancelled} onChange={(e) => { setShowCancelled(e.target.checked); setPage(1); }} />{t('filter.showCancelled')}</label>
        <div className="ms-auto flex gap-2">
          <Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={pdf} disabled={bad || report.total === 0}>{t('report.pdf')}</Button>
          <Button variant="outline" leftIcon={<FileSpreadsheet className="size-4" />} onClick={xlsx} disabled={bad || report.total === 0}>{t('report.excel')}</Button>
        </div>
      </div>
      {bad && <p role="alert" className="mb-3 text-sm text-danger-ink">{t('filter.badPeriod')}</p>}
      <Card>
        {rows.length === 0 ? (
          <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Wrench className="size-4" />{list.isPending ? t('loading') : search.trim() ? t('search.none') : t('empty')}</p>
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('title')}</caption>
              <thead className="text-muted-foreground"><tr>{['number', 'date', 'service', 'place', 'equipment', 'kind', 'intervention', 'technician'].map((c) => <th key={c} scope="col" className="p-2 text-start">{t(`cols.${c}`)}</th>)}<th scope="col" className="p-2"><span className="sr-only">{t('cols.actions')}</span></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`border-t border-border align-top ${r.cancelled ? 'text-muted-foreground line-through' : ''}`}>
                    <td className="p-2 font-medium whitespace-nowrap">{r.number}</td>
                    <td className="p-2 whitespace-nowrap">{f.date(r.day)}</td>
                    <td className="p-2">{r.unitName}</td>
                    <td className="p-2">{r.place}</td>
                    <td className="p-2">{r.equipment}</td>
                    <td className="p-2"><StatusBadge tone={kindTone(r.kind)}>{docs.kind(r)}</StatusBadge></td>
                    <td className="max-w-xs p-2">{r.intervention}{r.cancelled && <span className="block text-xs no-underline">{t('cancelledReason', { reason: r.cancelled.reason })}</span>}</td>
                    <td className="p-2">{r.technician}{r.external && <span className="ms-1 text-xs text-muted-foreground">({t('external')})</span>}</td>
                    <td className="p-2 text-end whitespace-nowrap">
                      {!r.cancelled && (
                        <Can permission={PERMISSIONS.maintenance.record}>
                          <Button size="sm" variant="ghost" aria-label={t('actions.edit')} leftIcon={<Pencil className="size-4" />} onClick={() => setEditing(r)}>{t('actions.edit')}</Button>
                          <Button size="sm" variant="ghost" aria-label={t('actions.cancel')} leftIcon={<XCircle className="size-4" />} onClick={() => setCancelling(r)}>{t('actions.cancel')}</Button>
                        </Can>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {found.length > PER_PAGE && <Pagination page={current} perPage={PER_PAGE} total={found.length} onPageChange={setPage} />}
      </Card>
      {editing && units.data && <MaintenanceDialog {...(editing !== 'new' ? { record: editing } : {})} units={units.data} onClose={() => setEditing(null)} />}
      {cancelling && <CancelMaintenanceDialog record={cancelling} onClose={() => setCancelling(null)} />}
    </>
  );
}
