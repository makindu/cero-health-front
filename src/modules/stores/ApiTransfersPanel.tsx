import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { DataTable, type Column } from '@/components/tables/data-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { parseNumberText } from '@/utils/numbers';
import type { StockItemHit } from '../administration/deposits-api';
import { ActionDialog } from '../finance/ActionDialog';
import { ItemPicker, newKey, useDeposits, useScope } from './ApiStockPanels';
import { apiTransfers, storeRightsApi, TRANSFER_STATUSES, type ReceiveLineInput, type StoreTransfer, type TransferStatus } from './transfers-api';
import { useStoreMutation } from './use-stores';

const day = (iso: string): string => iso.slice(0, 10);

/** Transferts entre magasins (API) : demande, validation (sortie FEFO), refus, annulation, réception lot par lot. Les droits sont ceux du membre sur chaque magasin. */
export function ApiTransfersPanel() {
  const { t } = useTranslation('stores');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState('');
  const list = useQuery({ queryKey: useScope('transfers', status), queryFn: () => apiTransfers.list(status), staleTime: 0 });
  const opened = (list.data ?? []).find((x) => x.id === openId) ?? null;
  const columns: Column<StoreTransfer>[] = [
    { id: 'number', header: t('api.transfers.number'), primary: true, cell: (x) => <span className="font-medium">{x.number}</span> },
    { id: 'date', header: t('api.date'), cell: (x) => day(x.createdAt) },
    { id: 'route', header: t('api.transfers.route'), cell: (x) => `${x.fromName} → ${x.toName}` },
    { id: 'lines', header: t('api.transfers.lines'), className: 'text-end', cell: (x) => x.lines.length },
    { id: 'status', header: t('api.status'), cell: (x) => t(`api.transfers.status.${x.status}`) },
    { id: 'open', header: '', cell: (x) => <Button size="sm" variant="outline" onClick={() => setOpenId(x.id)}>{t('common.open')}</Button> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('api.status')}>{(c) => <Select {...c} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t('api.allStatuses')}</option>{TRANSFER_STATUSES.map((s: TransferStatus) => <option key={s} value={s}>{t(`api.transfers.status.${s}`)}</option>)}</Select>}</FormField>
        <Button className="ms-auto" leftIcon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t('api.transfers.new')}</Button>
      </div>
      <Card><DataTable caption={t('tabs.transfers')} columns={columns} rows={list.data ?? []} getRowId={(x) => x.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('api.transfers.empty')} /></Card>
      {opened && <TransferDetail transfer={opened} onClose={() => setOpenId('')} />}
      {creating && <TransferForm onClose={() => setCreating(false)} />}
    </div>
  );
}

interface LineDraft { key: number; item: StockItemHit | null; quantity: string }

function TransferForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ key: 1, item: null, quantity: '' }]);
  const deposits = useDeposits();
  const key = useRef(newKey());
  const save = useStoreMutation((input: Parameters<typeof apiTransfers.create>[0]) => apiTransfers.create(input, key.current), { successTitle: t('api.transfers.saved'), onDone: onClose });
  const patch = (k: number, p: Partial<LineDraft>): void => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const qty = (l: LineDraft): number => parseNumberText(l.quantity);
  const ok = fromId !== '' && toId !== '' && fromId !== toId && lines.every((l) => l.item !== null && Number.isInteger(qty(l)) && qty(l) > 0);
  return (
    <ActionDialog open onClose={onClose} title={t('api.transfers.new')} description={t('api.transfers.intro')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={ok} wide="full"
      onSubmit={() => save.mutate({ fromId, toId, note, lines: lines.map((l) => ({ itemId: l.item?.id ?? '', quantity: qty(l) })) })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('api.transfers.from')} required>{(c) => <Select {...c} value={fromId} onChange={(e) => setFromId(e.target.value)}><option value="">{t('api.choose')}</option>{(deposits.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
        <FormField label={t('api.transfers.to')} required error={fromId !== '' && fromId === toId ? t('api.transfers.sameStore') : undefined}>{(c) => <Select {...c} value={toId} onChange={(e) => setToId(e.target.value)}><option value="">{t('api.choose')}</option>{(deposits.data ?? []).filter((d) => d.id !== fromId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
      </div>
      <FormField label={t('api.note')}>{(c) => <Input {...c} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
      <div className="mt-3 space-y-3">
        {lines.map((l) => (
          <div key={l.key} className="grid items-end gap-2 rounded-md border border-border p-3 sm:grid-cols-[3fr_1fr_auto]">
            <FormField label={t('api.item')} required>{() => <ItemPicker base picked={l.item} onPick={(item) => patch(l.key, { item })} />}</FormField>
            <FormField label={t('api.quantity')} required>{(c) => <NumberInput {...c} value={l.quantity} onValueChange={(v) => patch(l.key, { quantity: v })} />}</FormField>
            <Button variant="ghost" aria-label={t('api.purchases.removeLine')} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <Button variant="outline" leftIcon={<Plus className="size-4" />} onClick={() => setLines((all) => [...all, { key: Math.max(...all.map((x) => x.key)) + 1, item: null, quantity: '' }])}>{t('api.purchases.addLine')}</Button>
      </div>
    </ActionDialog>
  );
}

type Action = 'validate' | 'reject' | 'cancel' | 'receive';

function TransferDetail({ transfer, onClose }: { transfer: StoreTransfer; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [action, setAction] = useState<Action | null>(null);
  const fromRights = useQuery({ queryKey: useScope('rights', transfer.fromId), queryFn: () => storeRightsApi.mine(transfer.fromId), staleTime: 30_000 });
  const toRights = useQuery({ queryKey: useScope('rights', transfer.toId), queryFn: () => storeRightsApi.mine(transfer.toId), staleTime: 30_000 });
  const from = fromRights.data ?? [];
  const to = toRights.data ?? [];
  const pending = transfer.status === 'pending';
  const moving = transfer.status === 'in_transit';
  const canValidate = from.includes('validateTransfer');
  const buttons: { id: Action; show: boolean; tone?: 'danger' }[] = [
    { id: 'validate', show: pending && canValidate },
    { id: 'reject', show: pending && canValidate, tone: 'danger' },
    { id: 'cancel', show: (pending && (canValidate || from.includes('transfer'))) || (moving && canValidate), tone: 'danger' },
    { id: 'receive', show: moving && to.includes('receiveTransfer') },
  ];
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{transfer.number}</h3>
        <span className="text-sm text-muted-foreground">{transfer.fromName} → {transfer.toName} · {t(`api.transfers.status.${transfer.status}`)}</span>
        <Button className="ms-auto" size="sm" variant="ghost" onClick={onClose}>{t('common.close')}</Button>
      </div>
      {transfer.note !== '' && <p className="text-sm">{transfer.note}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-start text-muted-foreground"><th className="py-1 text-start">{t('api.item')}</th><th className="text-end">{t('api.transfers.requested')}</th><th className="text-end">{t('api.transfers.sent')}</th><th className="text-end">{t('api.transfers.received')}</th><th className="ps-3 text-start">{t('api.transfers.lots')}</th></tr></thead>
          <tbody>
            {transfer.lines.map((l) => (
              <tr key={l.itemId} className="border-t border-border align-top">
                <td className="py-1">{l.label}</td>
                <td className="text-end">{l.requested} {l.unit}</td>
                <td className="text-end">{l.sent === null ? '—' : l.sent}</td>
                <td className="text-end">{l.received === null ? '—' : l.received}{l.shortReason !== '' && <div className="text-xs text-muted-foreground">{l.shortReason}</div>}</td>
                <td className="ps-3 text-xs text-muted-foreground">{l.lots.map((x) => `${x.quantity}${x.batch ? ` · ${x.batch}` : ''}${x.expiresAt ? ` · ${x.expiresAt}` : ''}`).join(' | ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {transfer.closing && <p className="text-sm text-muted-foreground">{t('api.transfers.closedWhy')} : {transfer.closing.reason}</p>}
      <div className="flex flex-wrap gap-2">
        {buttons.filter((b) => b.show).map((b) => <Button key={b.id} variant={b.tone === 'danger' ? 'outline' : 'primary'} onClick={() => setAction(b.id)}>{t(`api.transfers.actions.${b.id}`)}</Button>)}
      </div>
      {action === 'validate' && <NoteDialog transfer={transfer} onClose={() => setAction(null)} />}
      {(action === 'reject' || action === 'cancel') && <ReasonDialog transfer={transfer} kind={action} onClose={() => setAction(null)} />}
      {action === 'receive' && <ReceiveDialog transfer={transfer} onClose={() => setAction(null)} />}
    </Card>
  );
}

function NoteDialog({ transfer, onClose }: { transfer: StoreTransfer; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [note, setNote] = useState('');
  const key = useRef(newKey());
  const run = useStoreMutation(() => apiTransfers.validate(transfer.id, note, key.current), { successTitle: t('api.transfers.validated'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('api.transfers.actions.validate')} description={t('api.transfers.validateIntro')} submitLabel={t('api.transfers.actions.validate')} pending={run.isPending} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('api.note')}>{(c) => <Input {...c} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

function ReasonDialog({ transfer, kind, onClose }: { transfer: StoreTransfer; kind: 'reject' | 'cancel'; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [reason, setReason] = useState('');
  const key = useRef(newKey());
  const run = useStoreMutation(() => (kind === 'reject' ? apiTransfers.reject(transfer.id, reason) : apiTransfers.cancel(transfer.id, reason, key.current)), { successTitle: t(`api.transfers.${kind}Done`), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t(`api.transfers.actions.${kind}`)} description={t(`api.transfers.${kind}Intro`)} submitLabel={t(`api.transfers.actions.${kind}`)} tone="danger" pending={run.isPending} canSubmit={reason.trim().length >= 2} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('api.reason')} required>{(c) => <Input {...c} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

/** Réception : quantité reçue par ligne (au plus ce qui a été envoyé) ; tout manque doit être expliqué. */
function ReceiveDialog({ transfer, onClose }: { transfer: StoreTransfer; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(transfer.lines.map((l) => [l.itemId, String(l.sent ?? l.requested)])));
  const [why, setWhy] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const key = useRef(newKey());
  const lines: ReceiveLineInput[] = transfer.lines.map((l) => ({ itemId: l.itemId, quantity: parseNumberText(qty[l.itemId] ?? ''), reason: why[l.itemId] ?? '' }));
  const sentOf = (itemId: string): number => transfer.lines.find((l) => l.itemId === itemId)?.sent ?? 0;
  const ok = lines.every((l) => Number.isInteger(l.quantity) && l.quantity >= 0 && l.quantity <= sentOf(l.itemId) && (l.quantity === sentOf(l.itemId) || l.reason.trim() !== ''));
  const run = useStoreMutation(() => apiTransfers.receive(transfer.id, lines, note, key.current), { successTitle: t('api.transfers.receivedDone'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('api.transfers.actions.receive')} description={t('api.transfers.receiveIntro')} submitLabel={t('api.transfers.actions.receive')} pending={run.isPending} canSubmit={ok} wide="full" onSubmit={() => run.mutate(undefined)}>
      <div className="space-y-3">
        {transfer.lines.map((l) => {
          const q = parseNumberText(qty[l.itemId] ?? '');
          const short = Number.isFinite(q) && q < (l.sent ?? 0);
          return (
            <div key={l.itemId} className="grid items-end gap-2 rounded-md border border-border p-3 sm:grid-cols-[2fr_1fr_2fr]">
              <div className="text-sm font-medium">{l.label}<div className="text-xs font-normal text-muted-foreground">{t('api.transfers.sent')} : {l.sent}</div></div>
              <FormField label={t('api.transfers.received')} required>{(c) => <NumberInput {...c} value={qty[l.itemId] ?? ''} onValueChange={(v) => setQty((all) => ({ ...all, [l.itemId]: v }))} />}</FormField>
              {short && <FormField label={t('api.transfers.shortReason')} required>{(c) => <Input {...c} maxLength={255} value={why[l.itemId] ?? ''} onChange={(e) => setWhy((all) => ({ ...all, [l.itemId]: e.target.value }))} />}</FormField>}
            </div>
          );
        })}
      </div>
      <FormField label={t('api.note')}>{(c) => <Input {...c} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}
