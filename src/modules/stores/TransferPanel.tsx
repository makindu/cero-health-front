import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { useFormatters } from '@/core/i18n/useFormatters';
import { StoreCan, hasStoreRight } from './StoreCan';
import { parseNumberText } from '@/utils/numbers';
import { ActionDialog } from '../finance/ActionDialog';
import { sentTotal, type Transfer, type TransferStatus } from './store-rules';
import { stores, type ItemChoice, type StoreOverview } from './store-service';
import { useItemChoices, useStoreMutation, useTransfers } from './use-stores';

const TONE: Record<TransferStatus, 'warning' | 'info' | 'success' | 'danger' | 'neutral'> = { pending: 'warning', inTransit: 'info', received: 'success', rejected: 'danger', cancelled: 'neutral' };
const PER_PAGE = 15;
export const TransferBadge = ({ status }: { status: TransferStatus }) => { const { t } = useTranslation('stores'); return <StatusBadge tone={TONE[status]}>{t(`transfer.status.${status}`)}</StatusBadge>; };

export function TransferPanel({ overview }: { overview: StoreOverview[] }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const list = useTransfers();
  const [status, setStatus] = useState<'' | TransferStatus>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const name = (id: string): string => overview.find((o) => o.store.id === id)?.store.name ?? id;
  const rows = useMemo(() => (list.data ?? []).filter((x) => status === '' || x.status === status), [list.data, status]);
  const columns: Column<Transfer>[] = [
    { id: 'number', header: t('transfer.number'), primary: true, cell: (x) => <span className="font-medium">{x.number}</span> },
    { id: 'route', header: t('transfer.route'), cell: (x) => `${name(x.fromId)} → ${name(x.toId)}` },
    { id: 'lines', header: t('transfer.lines'), cell: (x) => x.lines.map((l) => l.label).join(', ') },
    { id: 'status', header: t('transfer.statusLabel'), cell: (x) => <TransferBadge status={x.status} /> },
    { id: 'date', header: t('transfer.date'), cell: (x) => f.date(x.createdAt) },
    { id: 'open', header: '', className: 'text-end', cell: (x) => <Button size="sm" variant="outline" onClick={() => setOpenId(x.id)}>{t('common.open')}</Button> },
  ];
  const open = (list.data ?? []).find((x) => x.id === openId) ?? null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Select aria-label={t('transfer.statusLabel')} value={status} onChange={(e) => { setStatus(e.target.value as '' | TransferStatus); setPage(1); }}>
          <option value="">{t('transfer.allStatuses')}</option>
          {(['pending', 'inTransit', 'received', 'rejected', 'cancelled'] as const).map((s) => <option key={s} value={s}>{t(`transfer.status.${s}`)}</option>)}
        </Select>
        <div className="ms-auto"><StoreCan overview={overview} right="transfer"><Button leftIcon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t('transfer.new')}</Button></StoreCan></div>
      </div>
      <Card>
        <DataTable caption={t('tabs.transfers')} columns={columns} rows={rows.slice((page - 1) * PER_PAGE, page * PER_PAGE)} getRowId={(x) => x.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('transfer.empty')}
          pagination={{ page, perPage: PER_PAGE, total: rows.length, onPageChange: setPage }} />
      </Card>
      {creating && <RequestDialog overview={overview} onClose={() => setCreating(false)} />}
      {open && <TransferDialog transfer={open} overview={overview} onClose={() => setOpenId(null)} />}
    </div>
  );
}

interface DraftLine { key: number; itemId: string; qty: string }

function RequestDialog({ overview, onClose }: { overview: StoreOverview[]; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const items = useItemChoices();
  const active = overview.filter((o) => o.store.active);
  const origins = active.filter((o) => hasStoreRight(overview, o.store.id, 'transfer'));
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([{ key: 1, itemId: '', qty: '' }]);
  const save = useStoreMutation(stores.requestTransfer, { successTitle: t('done.transferRequest'), onDone: onClose });
  const patch = (key: number, change: Partial<DraftLine>): void => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const parsed = lines.map((l) => ({ itemId: l.itemId, quantity: parseNumberText(l.qty) }));
  const ok = fromId !== '' && toId !== '' && fromId !== toId && parsed.every((l) => l.itemId !== '' && l.quantity > 0) && new Set(parsed.map((l) => l.itemId)).size === parsed.length;
  return (
    <ActionDialog open onClose={onClose} title={t('transfer.newTitle')} description={t('transfer.newBody')} submitLabel={t('transfer.send')} pending={save.isPending} canSubmit={ok} wide="full"
      onSubmit={() => save.mutate({ fromId, toId, note, lines: parsed })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('transfer.from')} required>{(c) => <Select {...c} value={fromId} onChange={(e) => setFromId(e.target.value)}><option value="">{t('field.choose')}</option>{origins.map((o) => <option key={o.store.id} value={o.store.id}>{o.store.name}</option>)}</Select>}</FormField>
        <FormField label={t('transfer.to')} required>{(c) => <Select {...c} value={toId} onChange={(e) => setToId(e.target.value)}><option value="">{t('field.choose')}</option>{active.filter((o) => o.store.id !== fromId).map((o) => <option key={o.store.id} value={o.store.id}>{o.store.name}</option>)}</Select>}</FormField>
      </div>
      <div className="space-y-2">
        {lines.map((l) => {
          const item = (items.data ?? []).find((i) => i.id === l.itemId);
          return (
            <div key={l.key} className="grid items-end gap-2 sm:grid-cols-[1fr_9rem_auto]">
              <FormField label={t('field.item')} required>
                {(c) => <Autocomplete<ItemChoice> {...c} items={items.data ?? []} value={l.itemId} onChange={(v) => patch(l.key, { itemId: v })} getKey={(i) => i.id} getLabel={(i) => i.label} getSearch={(i) => `${i.label} ${i.code}`} emptyText={t('item.noMatch')} placeholder={t('item.search')} />}
              </FormField>
              <FormField label={item?.unit ? t('field.quantityIn', { unit: item.unit }) : t('field.quantity')} required>{(c) => <NumberInput {...c} decimal value={l.qty} onValueChange={(v) => patch(l.key, { qty: v })} />}</FormField>
              <Button variant="ghost" size="sm" aria-label={t('transfer.removeLine')} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Trash2 className="size-4" /></Button>
            </div>
          );
        })}
        <Button variant="outline" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setLines((all) => [...all, { key: Math.max(...all.map((x) => x.key)) + 1, itemId: '', qty: '' }])}>{t('transfer.addLine')}</Button>
      </div>
      <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

type Sub = null | 'reject' | 'cancel' | 'receive';

function TransferDialog({ transfer: x, overview, onClose }: { transfer: Transfer; overview: StoreOverview[]; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const [sub, setSub] = useState<Sub>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [got, setGot] = useState<Record<string, { qty: string; reason: string }>>(() => Object.fromEntries(x.lines.map((l) => [l.itemId, { qty: String(sentTotal(l)), reason: '' }])));
  const name = (id: string): string => overview.find((o) => o.store.id === id)?.store.name ?? id;
  const done = (): void => { setSub(null); setReason(''); };
  const approve = useStoreMutation((id: string) => stores.approveTransfer(id, note), { successTitle: t('done.transferApprove'), onDone: onClose });
  const reject = useStoreMutation((id: string) => stores.rejectTransfer(id, reason), { successTitle: t('done.transferReject'), onDone: () => { done(); onClose(); } });
  const cancel = useStoreMutation((id: string) => stores.cancelTransfer(id, reason), { successTitle: t('done.transferCancel'), onDone: () => { done(); onClose(); } });
  const receive = useStoreMutation((id: string) => stores.receiveTransfer(id, x.lines.reduce<Record<string, { quantity: number; reason: string }>>((acc, l) => { acc[l.itemId] = { quantity: parseNumberText(got[l.itemId]?.qty ?? ''), reason: got[l.itemId]?.reason ?? '' }; return acc; }, {}), note), { successTitle: t('done.transferReceive'), onDone: () => { done(); onClose(); } });
  const receiveOk = x.lines.every((l) => { const q = parseNumberText(got[l.itemId]?.qty ?? ''); return Number.isFinite(q) && q >= 0 && q <= sentTotal(l) && (q === sentTotal(l) || (got[l.itemId]?.reason ?? '').trim() !== ''); });
  const events: [string, string, string | undefined][] = [
    [t('transfer.ev.created'), `${x.createdBy} · ${f.dateTime(x.createdAt)}`, x.note || undefined],
    ...(x.validation ? [[t('transfer.ev.validated'), `${x.validation.by} · ${f.dateTime(x.validation.at)}`, x.validation.note] as [string, string, string | undefined]] : []),
    ...(x.reception ? [[t('transfer.ev.received'), `${x.reception.by} · ${f.dateTime(x.reception.at)}`, x.reception.note] as [string, string, string | undefined]] : []),
    ...(x.rejection ? [[t('transfer.ev.rejected'), `${x.rejection.by} · ${f.dateTime(x.rejection.at)}`, x.rejection.reason] as [string, string, string | undefined]] : []),
    ...(x.cancellation ? [[t('transfer.ev.cancelled'), `${x.cancellation.by} · ${f.dateTime(x.cancellation.at)}`, x.cancellation.reason] as [string, string, string | undefined]] : []),
  ];
  return (
    <>
      <Dialog open onClose={onClose} wide="full" title={`${x.number} — ${name(x.fromId)} → ${name(x.toId)}`} description={t(`transfer.hint.${x.status}`)}
        footer={<>
          <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
          {(x.status === 'pending' || x.status === 'inTransit') && <StoreCan overview={overview} storeId={x.fromId} right={['transfer', 'validateTransfer']}><Button variant="outline" onClick={() => setSub('cancel')}>{t('transfer.cancel')}</Button></StoreCan>}
          {x.status === 'pending' && <StoreCan overview={overview} storeId={x.fromId} right="validateTransfer"><Button variant="danger" onClick={() => setSub('reject')}>{t('transfer.reject')}</Button></StoreCan>}
          {x.status === 'pending' && <StoreCan overview={overview} storeId={x.fromId} right="validateTransfer"><Button loading={approve.isPending} onClick={() => approve.mutate(x.id)}>{t('transfer.approve')}</Button></StoreCan>}
          {x.status === 'inTransit' && <StoreCan overview={overview} storeId={x.toId} right="receiveTransfer"><Button onClick={() => setSub('receive')}>{t('transfer.receive')}</Button></StoreCan>}
        </>}>
        <div className="space-y-4 text-sm">
          <p><TransferBadge status={x.status} /></p>
          <table className="w-full">
            <caption className="sr-only">{t('transfer.lines')}</caption>
            <thead className="text-xs text-muted-foreground"><tr><th className="p-2 text-start">{t('field.item')}</th><th className="p-2 text-end">{t('transfer.requested')}</th><th className="p-2 text-end">{t('transfer.sent')}</th><th className="p-2 text-end">{t('transfer.gotten')}</th></tr></thead>
            <tbody>
              {x.lines.map((l) => (
                <tr key={l.itemId} className="border-t border-border align-top">
                  <td className="p-2"><span className="font-medium">{l.label}</span>{l.sent && <span className="block text-xs text-muted-foreground">{l.sent.map((s) => `${s.lotNumber} × ${f.number(s.quantity)}`).join(' · ')}</span>}{l.shortReason && <span className="block text-xs text-warning-ink">{t('transfer.gap')} : {l.shortReason}</span>}</td>
                  <td className="p-2 text-end tabular-nums">{f.number(l.requested)}</td>
                  <td className="p-2 text-end tabular-nums">{l.sent ? f.number(sentTotal(l)) : '—'}</td>
                  <td className="p-2 text-end tabular-nums">{l.received !== undefined ? f.number(l.received) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {x.status === 'pending' && <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>}
          <ol className="space-y-1 border-s-2 border-border ps-3 text-xs">
            {events.map(([title, who, text]) => <li key={title}><strong>{title}</strong> · {who}{text ? ` — ${text}` : ''}</li>)}
          </ol>
        </div>
      </Dialog>
      <ActionDialog open={sub === 'reject'} onClose={done} title={t('transfer.rejectTitle')} submitLabel={t('transfer.reject')} tone="danger" pending={reject.isPending} canSubmit={reason.trim() !== ''} onSubmit={() => reject.mutate(x.id)}>
        <FormField label={t('field.reason')} required>{(c) => <Input {...c} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
      </ActionDialog>
      <ActionDialog open={sub === 'cancel'} onClose={done} title={t('transfer.cancelTitle')} description={x.status === 'inTransit' ? t('transfer.cancelBack') : undefined} submitLabel={t('transfer.cancel')} tone="danger" pending={cancel.isPending} canSubmit={reason.trim() !== ''} onSubmit={() => cancel.mutate(x.id)}>
        <FormField label={t('field.reason')} required>{(c) => <Input {...c} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
      </ActionDialog>
      <ActionDialog open={sub === 'receive'} onClose={done} title={t('transfer.receiveTitle')} description={t('transfer.receiveBody')} submitLabel={t('transfer.receive')} pending={receive.isPending} canSubmit={receiveOk} onSubmit={() => receive.mutate(x.id)}>
        {x.lines.map((l) => {
          const q = parseNumberText(got[l.itemId]?.qty ?? '');
          const short = Number.isFinite(q) && q < sentTotal(l);
          return (
            <div key={l.itemId} className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_1fr]">
              <p className="pb-2 text-sm font-medium">{l.label}<span className="block text-xs font-normal text-muted-foreground">{t('transfer.sent')} : {f.number(sentTotal(l))}</span></p>
              <FormField label={t('transfer.gotten')} required>{(c) => <NumberInput {...c} decimal value={got[l.itemId]?.qty ?? ''} onValueChange={(v) => setGot((g) => ({ ...g, [l.itemId]: { qty: v, reason: g[l.itemId]?.reason ?? '' } }))} />}</FormField>
              {short && <FormField label={t('transfer.gapReason')} required>{(c) => <Input {...c} value={got[l.itemId]?.reason ?? ''} onChange={(e) => setGot((g) => ({ ...g, [l.itemId]: { qty: g[l.itemId]?.qty ?? '', reason: e.target.value } }))} />}</FormField>}
            </div>
          );
        })}
        <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
      </ActionDialog>
    </>
  );
}
