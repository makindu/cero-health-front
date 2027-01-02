import { Download, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchInput } from '@/components/forms/search-input';
import { Select } from '@/components/forms/controls';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PersonName } from '@/components/ui/avatar';
import { DataTable, type Column } from '@/components/tables/data-table';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { formatMoney, money } from '@/core/money/money';
import { XLSX_MIME, downloadBytes } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { LocalOnly } from '../finance/LocalOnly';
import { presetRange, type PeriodPreset } from '../structure/periods';
import { CaseDialog, CaseStatusBadge, RequestDialog, today } from './CaseDialogs';
import { STATUS_ORDER, isExpired, searchText, type CaseStatus, type SocialCase } from './case-rules';
import { SOCIAL_CASES_AVAILABLE, useCases, useReport } from './use-social-cases';

const PER_PAGE = 15;
const PRESETS: readonly PeriodPreset[] = ['thisMonth', 'lastMonth', 'thisYear'];

export default function SocialCasesPage() {
  const { t } = useTranslation('socialCases');
  if (!SOCIAL_CASES_AVAILABLE) return <LocalOnly title={t('title')} />;
  return <SocialCasesScreen />;
}

/** Une case de chiffre du rapport : le libellé en petit, le nombre en grand. */
function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border bg-surface-muted p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function SocialCasesScreen() {
  const { t, i18n } = useTranslation('socialCases');
  const f = useFormatters();
  const list = useCases();
  const [period, setPeriod] = useState<'all' | PeriodPreset>('thisMonth');
  const range = useMemo(() => (period === 'all' ? null : presetRange(period, new Date())), [period]);
  const report = useReport(range);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | CaseStatus | 'expired'>('');
  const [page, setPage] = useState(1);
  const [asking, setAsking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const cases = list.data ?? [];
  const day = today();
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => (status === '' || (status === 'expired' ? isExpired(c, day) : c.status === status)) && (q === '' || searchText(c).toLowerCase().includes(q)));
  }, [cases, search, status, day]);
  const toClose = cases.filter((c) => isExpired(c, day)).length;
  const exportXlsx = (): void => {
    const head = ['number', 'patient', 'status', 'requested', 'requestedBy', 'investigator', 'recommendation', 'decidedAt', 'decidedBy', 'from', 'to', 'category', 'note', 'closure'].map((k) => t(`export.header.${k}`));
    const body = rows.map((c) => [
      c.number, c.patientName, t(`status.${c.status}`) + (isExpired(c, day) ? ` (${t('status.expired')})` : ''), c.requestedAt.slice(0, 10), c.requestedBy, c.investigator ?? '',
      c.investigation?.recommendation ? t(`inv.rec.${c.investigation.recommendation}`) : '', c.decision?.at.slice(0, 10) ?? '', c.decision?.by ?? '', c.decision?.validFrom ?? '', c.decision?.validTo ?? '',
      c.decision?.categoryId ?? '', c.decision?.note ?? '', c.closure ? `${c.closure.at.slice(0, 10)} — ${c.closure.reason}` : '',
    ]);
    downloadBytes(`${t('export.file')}.xlsx`, buildXlsx(t('export.sheet'), [head, ...body]), XLSX_MIME);
  };
  const columns: Column<SocialCase>[] = [
    { id: 'number', header: t('columns.number'), cell: (c) => c.number },
    { id: 'patient', header: t('columns.patient'), cell: (c) => <PersonName name={c.patientName} />, primary: true },
    { id: 'status', header: t('columns.status'), cell: (c) => <CaseStatusBadge c={c} /> },
    { id: 'requested', header: t('columns.requested'), cell: (c) => f.date(c.requestedAt) },
    { id: 'period', header: t('columns.period'), cell: (c) => (c.decision?.validFrom && c.decision.validTo ? `${f.date(c.decision.validFrom)} → ${f.date(c.decision.validTo)}` : '—') },
    { id: 'open', header: '', cell: (c) => <Button size="sm" variant="outline" onClick={() => setOpenId(c.id)}>{t('open')}</Button> },
  ];
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')} actions={<><Button variant="outline" leftIcon={<Download className="size-4" />} disabled={rows.length === 0} onClick={exportXlsx}>{t('export.button')}</Button><Can permission={P.socialCases.request}><Button leftIcon={<Plus className="size-4" />} onClick={() => setAsking(true)}>{t('new')}</Button></Can></>} />
      {toClose > 0 && <p role="status" className="mb-3 rounded-md bg-warning-soft p-2 text-sm text-warning-ink">{t('toClose', { count: toClose })} <button type="button" className="underline" onClick={() => { setStatus('expired'); setPage(1); }}>{t('showThem')}</button></p>}
      <Card
        className="mb-4"
        title={t('report.title')}
        actions={
          <Select aria-label={t('report.period')} className="w-48" value={period} onChange={(e) => setPeriod(e.target.value as 'all' | PeriodPreset)}>
            <option value="all">{t('report.all')}</option>
            {PRESETS.map((p) => <option key={p} value={p}>{t(`report.presets.${p}`)}</option>)}
          </Select>
        }
      >
        {report.data && (
          <div className="space-y-4">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label={t('report.pending')} value={report.data.summary.pending} />
              <Stat label={t('report.running')} value={report.data.summary.running} />
              <Stat label={t('report.rejected')} value={report.data.summary.byStatus.rejected} />
              <Stat label={t('report.closed')} value={report.data.summary.byStatus.closed} />
            </dl>
            <div className="rounded-lg bg-primary-soft p-4 text-primary-ink">
              <p className="text-sm">{t('report.covered')}</p>
              {report.data.covered.length === 0 ? (
                <p className="mt-1 text-lg font-medium">{t('report.noneCovered')}</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {report.data.covered.map((x) => (
                    <li key={x.currency} className="flex flex-wrap items-baseline gap-x-3">
                      <span className="text-2xl font-semibold tabular-nums">{formatMoney(money(x.amount, x.currency), i18n.language)}</span>
                      <span className="text-sm">{t('report.coveredDetail', { patients: x.patients, lines: x.lines })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-border p-4">
          <SearchInput label={t('search')} value={search} onChange={(v) => { setSearch(v); setPage(1); }} />
          <Select aria-label={t('columns.status')} value={status} onChange={(e) => { setStatus(e.target.value as '' | CaseStatus | 'expired'); setPage(1); }} className="w-56">
            <option value="">{t('allStatuses')}</option>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
            <option value="expired">{t('status.expired')}</option>
          </Select>
        </div>
        <DataTable caption={t('title')} columns={columns} rows={rows.slice((page - 1) * PER_PAGE, page * PER_PAGE)} getRowId={(c) => c.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()}
          emptyTitle={t('empty')} emptyDescription={t('emptyHint')} pagination={{ page, perPage: PER_PAGE, total: rows.length, onPageChange: setPage }} />
      </Card>
      {asking && <RequestDialog onClose={() => setAsking(false)} />}
      {openId && <CaseDialog id={openId} cases={cases} onClose={() => setOpenId(null)} />}
    </>
  );
}
