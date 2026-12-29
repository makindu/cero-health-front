import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateField, Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { DataTable, type Column } from '@/components/tables/data-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { parseNumberText } from '@/utils/numbers';
import type { StockItemHit } from '../administration/deposits-api';
import { ActionDialog } from '../finance/ActionDialog';
import { ItemPicker, newKey, useDeposits, useScope } from './ApiStockPanels';
import { apiInventories, INVENTORY_STATUSES, lineGap, type CountDraft, type FoundDraft, type StoreInventory } from './inventories-api';
import { storeRightsApi } from './transfers-api';
import { useStoreMutation } from './use-stores';

const day = (iso: string): string => iso.slice(0, 10);

/** Inventaires de magasin (API) : ouverture, comptage lot par lot, lots trouvés, soumission, validation par une autre personne, annulation. */
export function ApiInventoriesPanel() {
  const { t } = useTranslation('stores');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState('');
  const list = useQuery({ queryKey: useScope('inventories', status), queryFn: () => apiInventories.list(status), staleTime: 0 });
  const opened = (list.data ?? []).find((x) => x.id === openId) ?? null;
  const columns: Column<StoreInventory>[] = [
    { id: 'number', header: t('api.inventories.number'), primary: true, cell: (x) => <span className="font-medium">{x.number}</span> },
    { id: 'date', header: t('api.date'), cell: (x) => day(x.createdAt) },
    { id: 'deposit', header: t('api.deposit'), cell: (x) => x.depositName },
    { id: 'lines', header: t('api.inventories.lines'), className: 'text-end', cell: (x) => x.lines.length },
    { id: 'status', header: t('api.status'), cell: (x) => t(`api.inventories.status.${x.status}`) },
    { id: 'open', header: '', cell: (x) => <Button size="sm" variant="outline" onClick={() => setOpenId(x.id)}>{t('common.open')}</Button> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('api.status')}>{(c) => <Select {...c} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t('api.allStatuses')}</option>{INVENTORY_STATUSES.map((s) => <option key={s} value={s}>{t(`api.inventories.status.${s}`)}</option>)}</Select>}</FormField>
        <Button className="ms-auto" leftIcon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t('api.inventories.new')}</Button>
      </div>
      <Card><DataTable caption={t('tabs.inventories')} columns={columns} rows={list.data ?? []} getRowId={(x) => x.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('api.inventories.empty')} /></Card>
      {opened && <InventoryDetail inventory={opened} onClose={() => setOpenId('')} />}
      {creating && <OpenForm onClose={(id) => { setCreating(false); if (id) setOpenId(id); }} />}
    </div>
  );
}

function OpenForm({ onClose }: { onClose: (openedId?: string) => void }) {
  const { t } = useTranslation('stores');
  const [depositId, setDepositId] = useState('');
  const [note, setNote] = useState('');
  const deposits = useDeposits();
  const key = useRef(newKey());
  const save = useStoreMutation(() => apiInventories.open(depositId, note, key.current), { successTitle: t('api.inventories.opened'), onDone: (inv) => onClose(inv.id) });
  return (
    <ActionDialog open onClose={() => onClose()} title={t('api.inventories.new')} description={t('api.inventories.intro')} submitLabel={t('api.inventories.open')} pending={save.isPending} canSubmit={depositId !== ''} onSubmit={() => save.mutate(undefined)}>
      <FormField label={t('api.deposit')} required>{(c) => <Select {...c} value={depositId} onChange={(e) => setDepositId(e.target.value)}><option value="">{t('api.choose')}</option>{(deposits.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
      <FormField label={t('api.note')}>{(c) => <Input {...c} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

interface FoundRow extends FoundDraft { key: number; item: StockItemHit | null; qty: string }

function InventoryDetail({ inventory, onClose }: { inventory: StoreInventory; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const rights = useQuery({ queryKey: useScope('rights', inventory.depositId), queryFn: () => storeRightsApi.mine(inventory.depositId), staleTime: 30_000 });
  const mine = rights.data ?? [];
  const editable = inventory.status === 'counting' && mine.includes('count');
  const [counts, setCounts] = useState<Record<string, { counted: string; reason: string }>>({});
  const [found, setFound] = useState<FoundRow[]>([]);
  const [dialog, setDialog] = useState<'validate' | 'cancel' | null>(null);
  const key = useRef(newKey());
  // Le brouillon repart du serveur à chaque ouverture ou changement d'inventaire.
  useEffect(() => {
    setCounts(Object.fromEntries(inventory.lines.filter((l) => !l.found).map((l) => [l.id, { counted: l.counted === null ? '' : String(l.counted), reason: l.reason }])));
    setFound(inventory.lines.filter((l) => l.found).map((l, i) => ({ key: i + 1, item: null, qty: String(l.counted ?? ''), itemId: l.itemId, batch: l.batch, expiresAt: l.expiresAt, counted: l.counted ?? 0, reason: l.reason })));
  }, [inventory.id, inventory.status, inventory.lines]);

  const drafts: CountDraft[] = inventory.lines.filter((l) => !l.found).map((l) => ({ lineId: l.id, counted: counts[l.id]?.counted ?? '', reason: counts[l.id]?.reason ?? '' }));
  const foundDrafts: FoundDraft[] = found.map((f) => ({ itemId: f.item?.id ?? f.itemId, batch: f.batch, expiresAt: f.expiresAt, counted: parseNumberText(f.qty), reason: f.reason }));
  const foundOk = foundDrafts.every((f) => f.itemId !== '' && Number.isInteger(f.counted) && f.counted > 0 && f.reason.trim() !== '');
  const countsOk = drafts.every((d) => d.counted === '' || (Number.isInteger(parseNumberText(d.counted)) && parseNumberText(d.counted) >= 0));
  const save = useStoreMutation(() => apiInventories.saveCount(inventory.id, drafts, foundDrafts), { successTitle: t('api.inventories.saved') });
  const submit = useStoreMutation(async () => { await apiInventories.saveCount(inventory.id, drafts, foundDrafts); return apiInventories.submit(inventory.id, key.current); }, { successTitle: t('api.inventories.submitted') });
  const patch = (id: string, p: Partial<{ counted: string; reason: string }>): void => setCounts((all) => ({ ...all, [id]: { counted: all[id]?.counted ?? '', reason: all[id]?.reason ?? '', ...p } }));
  const patchFound = (k: number, p: Partial<FoundRow>): void => setFound((all) => all.map((f) => (f.key === k ? { ...f, ...p } : f)));
  const ready = editable && countsOk && foundOk;

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{inventory.number}</h3>
        <span className="text-sm text-muted-foreground">{inventory.depositName} · {t(`api.inventories.status.${inventory.status}`)}</span>
        <Button className="ms-auto" size="sm" variant="ghost" onClick={onClose}>{t('common.close')}</Button>
      </div>
      {inventory.note !== '' && <p className="text-sm">{inventory.note}</p>}
      {inventory.cancellation && <p className="text-sm text-muted-foreground">{t('api.transfers.closedWhy')} : {inventory.cancellation.reason}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-muted-foreground"><th className="py-1 text-start">{t('api.item')}</th><th className="text-start">{t('api.inventories.lot')}</th><th className="text-end">{t('api.inventories.expected')}</th><th className="text-end">{t('api.inventories.counted')}</th><th className="text-end">{t('api.inventories.gap')}</th><th className="ps-3 text-start">{t('api.inventories.gapReason')}</th></tr></thead>
          <tbody>
            {inventory.lines.filter((l) => !l.found).map((l) => {
              const d = counts[l.id] ?? { counted: '', reason: '' };
              const gap = editable ? (d.counted === '' ? null : lineGap(l.expected, parseNumberText(d.counted))) : lineGap(l.expected, l.counted);
              return (
                <tr key={l.id} className="border-t border-border align-top">
                  <td className="py-1">{l.label}</td>
                  <td className="text-xs text-muted-foreground">{[l.batch, l.expiresAt].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="text-end">{l.expected}</td>
                  <td className="text-end">{editable ? <NumberInput aria-label={t('api.inventories.counted')} className="w-24 text-end" value={d.counted} onValueChange={(v) => patch(l.id, { counted: v })} /> : (l.counted ?? '—')}</td>
                  <td className="text-end">{gap === null || Number.isNaN(gap) ? '—' : gap > 0 ? `+${gap}` : gap}</td>
                  <td className="ps-3">{editable ? (gap !== null && gap !== 0 ? <Input aria-label={t('api.inventories.gapReason')} maxLength={255} value={d.reason} onChange={(e) => patch(l.id, { reason: e.target.value })} /> : null) : l.reason}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(editable || found.length > 0) && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">{t('api.inventories.foundTitle')}</h4>
          {found.map((f) => editable ? (
            <div key={f.key} className="grid items-end gap-2 rounded-md border border-border p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_2fr_auto]">
              <FormField label={t('api.item')} required>{() => <ItemPicker base picked={f.item} onPick={(item) => patchFound(f.key, { item })} />}</FormField>
              <FormField label={t('api.inventories.batch')}>{(c) => <Input {...c} maxLength={60} value={f.batch} onChange={(e) => patchFound(f.key, { batch: e.target.value })} />}</FormField>
              <FormField label={t('api.purchases.expiry')}>{(c) => <DateField {...c} value={f.expiresAt} onChange={(e) => patchFound(f.key, { expiresAt: e.target.value })} />}</FormField>
              <FormField label={t('api.inventories.counted')} required>{(c) => <NumberInput {...c} value={f.qty} onValueChange={(v) => patchFound(f.key, { qty: v })} />}</FormField>
              <FormField label={t('api.inventories.gapReason')} required>{(c) => <Input {...c} maxLength={255} value={f.reason} onChange={(e) => patchFound(f.key, { reason: e.target.value })} />}</FormField>
              <Button variant="ghost" aria-label={t('api.purchases.removeLine')} onClick={() => setFound((all) => all.filter((x) => x.key !== f.key))}><Trash2 className="size-4" /></Button>
            </div>
          ) : null)}
          {!editable && inventory.lines.filter((l) => l.found).map((l) => <p key={l.id} className="text-sm">{l.label} — {l.counted} · {l.reason}</p>)}
          {editable && <Button variant="outline" leftIcon={<Plus className="size-4" />} onClick={() => setFound((all) => [...all, { key: Math.max(0, ...all.map((x) => x.key)) + 1, item: null, qty: '', itemId: '', batch: '', expiresAt: '', counted: 0, reason: '' }])}>{t('api.inventories.addFound')}</Button>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {editable && <Button variant="outline" disabled={!ready || save.isPending} onClick={() => save.mutate(undefined)}>{t('api.inventories.saveCount')}</Button>}
        {editable && <Button disabled={!ready || submit.isPending} onClick={() => submit.mutate(undefined)}>{t('api.inventories.submit')}</Button>}
        {inventory.status === 'submitted' && mine.includes('validateCount') && <Button onClick={() => setDialog('validate')}>{t('api.inventories.validate')}</Button>}
        {(inventory.status === 'counting' || inventory.status === 'submitted') && (mine.includes('count') || mine.includes('validateCount')) && <Button variant="outline" onClick={() => setDialog('cancel')}>{t('api.inventories.cancel')}</Button>}
      </div>
      {dialog === 'validate' && <ValidateDialog inventory={inventory} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelDialog inventory={inventory} onClose={() => setDialog(null)} />}
    </Card>
  );
}

function ValidateDialog({ inventory, onClose }: { inventory: StoreInventory; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [note, setNote] = useState('');
  const key = useRef(newKey());
  const run = useStoreMutation(() => apiInventories.validate(inventory.id, note, key.current), { successTitle: t('api.inventories.validated'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('api.inventories.validate')} description={t('api.inventories.validateIntro')} submitLabel={t('api.inventories.validate')} pending={run.isPending} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('api.note')}>{(c) => <Input {...c} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

function CancelDialog({ inventory, onClose }: { inventory: StoreInventory; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [reason, setReason] = useState('');
  const key = useRef(newKey());
  const run = useStoreMutation(() => apiInventories.cancel(inventory.id, reason, key.current), { successTitle: t('api.inventories.cancelled'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('api.inventories.cancel')} description={t('api.inventories.cancelIntro')} submitLabel={t('api.inventories.cancel')} tone="danger" pending={run.isPending} canSubmit={reason.trim().length >= 2} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('api.reason')} required>{(c) => <Input {...c} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}
