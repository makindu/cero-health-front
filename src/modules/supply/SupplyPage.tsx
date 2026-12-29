import { Check, FileText, PackageCheck, Plus, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchInput } from '@/components/forms/search-input';
import { useAuth } from '@/core/auth/cero-id';
import { PageHeader } from '@/components/layout/page-header';
import { Pagination } from '@/components/tables/pagination';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can, usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { SupplySetupError, supplyApi } from './supply-api';
import { referenceFromApi } from '../_shared/reference-data';
import { useStoreMutation } from '../stores/use-stores';
import { PDF_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { LocalOnly } from '../finance/LocalOnly';
import { useMoney } from '../finance/use-finance';
import { STOCK_CURRENCY } from '../stores/cost-input';
import { ApproveDialog, CheckDialog, CloseDialog, ReceiveSupplyDialog, RequestDialog, ValidateDialog } from './SupplyDialogs';
import { supplyBlocks } from './supply-doc';
import { canCancel, requestedTotal, SUPPLY_ACTIVE, type SupplyLine, type SupplyRequest, type SupplyStatus } from './supply-rules';
import { useSupplyDocs } from './use-supply-docs';
import { SUPPLY_AVAILABLE, useSupplyList, useSupplySettings, useSupplySetup } from './use-supply';

const TONE: Record<SupplyStatus, 'info' | 'warning' | 'success' | 'danger' | 'neutral'> = { submitted: 'info', validated: 'info', checked: 'warning', approved: 'warning', received: 'success', rejected: 'danger', cancelled: 'neutral' };
const PER_PAGE = 10;
const norm = (v: string): string => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
type Action = { kind: 'validate' | 'check' | 'approve' | 'receive' | 'reject' | 'cancel'; request: SupplyRequest };

export default function SupplyPage() {
  const { t } = useTranslation('supply');
  if (!SUPPLY_AVAILABLE) return <LocalOnly title={t('title')} />;
  return <SupplyScreen />;
}

function SupplyScreen() {
  const { t } = useTranslation('supply');
  const { can } = usePermissions();
  const list = useSupplyList();
  const setup = useSupplySetup();
  const circuit = useSupplySettings();
  const connected = referenceFromApi();
  // Connecté : la validation du service est exigée sauf réglage contraire ; en démo locale il n'y a pas cette étape.
  const requireUnit = connected ? (circuit.data?.requireUnitValidation ?? true) : false;
  const saveCircuit = useStoreMutation(supplyApi.updateSettings, { successTitle: t('settings.saved') });
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [filter, setFilter] = useState<'active' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = norm(search.trim());
  const found = (list.data ?? []).filter((r) => (filter === 'all' || SUPPLY_ACTIVE.includes(r.status))
    && (q === '' || norm([r.number, r.subject, r.unitName ?? '', r.toStoreName, r.created.by, ...r.lines.map((l) => l.label)].join(' ')).includes(q)));
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const rows = found.slice((Math.min(page, pages) - 1) * PER_PAGE, Math.min(page, pages) * PER_PAGE);
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')}
        actions={<Can permission={PERMISSIONS.supply.request}><Button leftIcon={<Plus className="size-4" />} disabled={!setup.data} onClick={() => setCreating(true)}>{t('create.open')}</Button></Can>} />
      {setup.isError && <p role="alert" className="mb-3 text-sm text-danger">{t(setup.error instanceof SupplySetupError && setup.error.part === 'noUnit' ? 'setupNoUnit' : setup.error instanceof SupplySetupError && setup.error.part === 'units' ? 'setupFailedUnits' : setup.error instanceof SupplySetupError && setup.error.part === 'stores' ? 'setupFailedStores' : 'setupFailedItems')}</p>}
      {connected && can(PERMISSIONS.supply.settings) && circuit.data && (
        <label className="mb-3 flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={circuit.data.requireUnitValidation} disabled={saveCircuit.isPending} onChange={(e) => saveCircuit.mutate(e.target.checked)} />
          <span>{t('settings.requireUnit')}</span>
        </label>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex gap-2" role="group" aria-label={t('filter.label')}>
          {(['active', 'all'] as const).map((f) => <Button key={f} size="sm" variant={filter === f ? 'primary' : 'outline'} aria-pressed={filter === f} onClick={() => { setFilter(f); setPage(1); }}>{t(`filter.${f}`)}</Button>)}
        </div>
        <div className="min-w-64 flex-1 sm:max-w-md"><SearchInput label={t('search.label')} placeholder={t('search.placeholder')} value={search} onChange={(v) => { setSearch(v); setPage(1); }} /></div>
      </div>
      {rows.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{list.isPending ? t('loading') : search.trim() ? t('search.none') : t('empty')}</p> : (
        <div className="space-y-4">{rows.map((r) => <RequestCard key={r.id} request={r} can={can} requireUnit={requireUnit} onAction={(kind) => setAction({ kind, request: r })} />)}</div>
      )}
      {found.length > PER_PAGE && <div className="mt-4 rounded-lg border"><Pagination page={Math.min(page, pages)} perPage={PER_PAGE} total={found.length} onPageChange={setPage} /></div>}
      {creating && setup.data && <RequestDialog setup={setup.data} onClose={() => setCreating(false)} />}
      {action?.kind === 'validate' && <ValidateDialog request={action.request} onClose={() => setAction(null)} />}
      {action?.kind === 'check' && <CheckDialog request={action.request} onClose={() => setAction(null)} />}
      {action?.kind === 'approve' && <ApproveDialog request={action.request} onClose={() => setAction(null)} />}
      {action?.kind === 'receive' && <ReceiveSupplyDialog request={action.request} onClose={() => setAction(null)} />}
      {(action?.kind === 'reject' || action?.kind === 'cancel') && <CloseDialog request={action.request} mode={action.kind} onClose={() => setAction(null)} />}
    </>
  );
}

function RequestCard({ request: r, can, requireUnit, onAction }: { request: SupplyRequest; can: (p: string) => boolean; requireUnit: boolean; onAction: (kind: Action['kind']) => void }) {
  const { t } = useTranslation('supply');
  const f = useFormatters();
  const money = useMoney();
  const docs = useSupplyDocs();
  const open = SUPPLY_ACTIVE.includes(r.status);
  const { user } = useAuth();
  const mayCancel = canCancel(r, user?.id === undefined ? undefined : String(user.id), referenceFromApi());
  const print = (): void => {
    const L = docs.labels(r);
    downloadBytes(safeFilename(`${t('doc.file')}-${r.number}`, 'pdf', r.created.at.slice(0, 10)), buildDocumentPdf(supplyBlocks(r, L), docs.meta(L.title(r.number))), PDF_MIME);
  };
  // Total du moment : quantités accordées si la vérification est faite, sinon quantités demandées ; au prix reçu, sinon au prix unitaire fixé.
  const qtyOf = (l: SupplyLine): number => l.received ?? l.granted ?? l.requested;
  const priceOf = (l: SupplyLine): number | undefined => l.unitCost ?? l.estimate;
  const lineTotal = (l: SupplyLine): number | undefined => (priceOf(l) === undefined ? undefined : Math.round(qtyOf(l) * priceOf(l)!));
  const live = r.checked ? r.lines.filter((l) => (l.granted ?? 0) > 0) : r.lines;
  const grandTotal = r.received ? { amount: r.received.amount, complete: true } : r.checked ? { amount: live.reduce((x, l) => x + (lineTotal(l) ?? 0), 0), complete: live.every((l) => priceOf(l) !== undefined) } : requestedTotal(r.lines);
  const trail = [
    { label: t('steps.requested'), s: r.created }, ...(r.validated ? [{ label: t('steps.validated'), s: r.validated }] : []), ...(r.checked ? [{ label: t('steps.checked'), s: r.checked }] : []), ...(r.approved ? [{ label: t('steps.approved'), s: r.approved }] : []),
    ...(r.received ? [{ label: t('steps.received'), s: r.received }] : []), ...(r.closed ? [{ label: t(`status.${r.closed.stage}`), s: r.closed }] : []),
  ];
  return (
    <Card title={`${r.number} — ${r.subject}`} description={`${r.unitName ? `${r.unitName} → ` : '→ '}${r.toStoreName}${r.neededBy ? ` · ${t('field.neededBy')} ${f.date(r.neededBy)}` : ''}`}
      actions={<div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={TONE[r.status]}>{t(r.status === 'submitted' && requireUnit ? 'status.toValidate' : `status.${r.status}`)}</StatusBadge>
        <Button size="sm" variant="outline" leftIcon={<FileText className="size-4" />} onClick={print}>{t('print')}</Button>
      </div>}>
      <div className="overflow-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('lines')}</caption>
          <thead className="text-muted-foreground"><tr><th className="p-2 text-start">{t('doc.designation')}</th><th className="p-2 text-end">{t('doc.requested')}</th><th className="p-2 text-end">{t('doc.granted')}</th><th className="p-2 text-end">{t('doc.unitPrice')}</th><th className="p-2 text-end">{t('doc.lineTotal')}</th>{r.received && <th className="p-2 text-end">{t('doc.received')}</th>}</tr></thead>
          <tbody>{r.lines.map((l) => (
            <tr key={l.itemId} className="border-t border-border">
              <td className="p-2">{l.label}</td>
              <td className="whitespace-nowrap p-2 text-end tabular-nums">{f.number(l.requested)} {l.unit}</td>
              <td className="whitespace-nowrap p-2 text-end tabular-nums">{l.granted === undefined ? '—' : `${f.number(l.granted)} ${l.unit}`}</td>
              <td className="whitespace-nowrap p-2 text-end tabular-nums">{l.unitCost !== undefined ? money(l.unitCost, STOCK_CURRENCY) : l.estimate !== undefined ? money(l.estimate, STOCK_CURRENCY) : '—'}</td>
              <td className="whitespace-nowrap p-2 text-end tabular-nums">{lineTotal(l) === undefined ? '—' : money(lineTotal(l)!, STOCK_CURRENCY)}</td>
              {r.received && <td className="whitespace-nowrap p-2 text-end tabular-nums">{l.received === undefined ? '—' : `${f.number(l.received)} ${l.unit}`}</td>}
            </tr>
          ))}</tbody>
          <tfoot><tr className="border-t border-border bg-surface font-semibold"><td className="p-2" colSpan={r.received ? 4 : 4}>{t(grandTotal.complete ? 'doc.generalTotal' : 'doc.partialTotal')}</td><td className="whitespace-nowrap p-2 text-end tabular-nums">{money(grandTotal.amount, STOCK_CURRENCY)}</td>{r.received && <td />}</tr></tfoot>
        </table>
      </div>
      <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
        {trail.map((x) => <li key={x.label}>{x.label} : {x.s.by} · {f.dateTime(new Date(x.s.at))}{x.s.note ? ` — ${x.s.note}` : ''}</li>)}
        {r.approved && <li>{t('doc.authorized')} : {money(r.approved.authorized, STOCK_CURRENCY)}</li>}
        {r.approved && r.expenseId && <li>{t('expenseLine', { amount: money(r.approved.authorized, STOCK_CURRENCY) })}</li>}
        {r.received && <li>{t(r.expenseId ? 'receivedLineApproved' : 'receivedLine', { amount: money(r.received.amount, STOCK_CURRENCY), lot: r.received.lotNumber })}</li>}
      </ul>
      {open && (
        <div className="mt-3 flex flex-wrap gap-2">
          {r.status === 'submitted' && r.canValidate && <Button size="sm" leftIcon={<UserCheck className="size-4" />} onClick={() => onAction('validate')}>{t('validate.open')}</Button>}
          {(r.status === 'validated' || (r.status === 'submitted' && !requireUnit)) && can(PERMISSIONS.supply.check) && <Button size="sm" leftIcon={<ShieldCheck className="size-4" />} onClick={() => onAction('check')}>{t('check.open')}</Button>}
          {r.status === 'checked' && can(PERMISSIONS.supply.approve) && <Button size="sm" leftIcon={<Check className="size-4" />} onClick={() => onAction('approve')}>{t('approve.open')}</Button>}
          {r.status === 'approved' && can(PERMISSIONS.supply.receive) && <Button size="sm" leftIcon={<PackageCheck className="size-4" />} onClick={() => onAction('receive')}>{t('receive.open')}</Button>}
          {((r.status === 'submitted' && (requireUnit ? r.canValidate === true : can(PERMISSIONS.supply.check))) || (r.status === 'validated' && can(PERMISSIONS.supply.check)) || (r.status === 'checked' && can(PERMISSIONS.supply.approve))) && <Button size="sm" variant="outline" leftIcon={<X className="size-4" />} onClick={() => onAction('reject')}>{t('reject.open')}</Button>}
          {mayCancel && <Button size="sm" variant="ghost" onClick={() => onAction('cancel')}>{t('cancel.open')}</Button>}
        </div>
      )}
    </Card>
  );
}
