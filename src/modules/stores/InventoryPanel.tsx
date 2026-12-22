import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { DateField, Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { XLSX_MIME, downloadBytes } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { useFormatters } from '@/core/i18n/useFormatters';
import { StoreCan, hasStoreRight } from './StoreCan';
import { parseNumberText } from '@/utils/numbers';
import { ActionDialog } from '../finance/ActionDialog';
import { difference, type Inventory, type InventoryStatus } from './store-rules';
import { stores, type ItemChoice, type StoreOverview } from './store-service';
import { useInventories, useItemChoices, useStoreMutation } from './use-stores';

const TONE: Record<InventoryStatus, 'info' | 'warning' | 'success' | 'neutral'> = { counting: 'info', submitted: 'warning', validated: 'success', cancelled: 'neutral' };
const PER_PAGE = 15;
const InvBadge = ({ status }: { status: InventoryStatus }) => { const { t } = useTranslation('stores'); return <StatusBadge tone={TONE[status]}>{t(`inventory.status.${status}`)}</StatusBadge>; };

export function InventoryPanel({ overview }: { overview: StoreOverview[] }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const list = useInventories();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const name = (id: string): string => overview.find((o) => o.store.id === id)?.store.name ?? id;
  const rows = list.data ?? [];
  const columns: Column<Inventory>[] = [
    { id: 'number', header: t('transfer.number'), primary: true, cell: (x) => <span className="font-medium">{x.number}</span> },
    { id: 'store', header: t('field.store'), cell: (x) => name(x.storeId) },
    { id: 'status', header: t('transfer.statusLabel'), cell: (x) => <InvBadge status={x.status} /> },
    { id: 'lines', header: t('inventory.linesCount'), className: 'text-end tabular-nums', cell: (x) => x.lines.length },
    { id: 'gaps', header: t('inventory.gaps'), className: 'text-end tabular-nums', cell: (x) => x.lines.filter((l) => difference(l) !== 0).length },
    { id: 'date', header: t('transfer.date'), cell: (x) => f.date(x.openedAt) },
    { id: 'open', header: '', className: 'text-end', cell: (x) => <Button size="sm" variant="outline" onClick={() => setOpenId(x.id)}>{t('common.open')}</Button> },
  ];
  const open = rows.find((x) => x.id === openId) ?? null;
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><StoreCan overview={overview} right="count"><Button leftIcon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t('inventory.new')}</Button></StoreCan></div>
      <Card>
        <DataTable caption={t('tabs.inventories')} columns={columns} rows={rows.slice((page - 1) * PER_PAGE, page * PER_PAGE)} getRowId={(x) => x.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('inventory.empty')}
          pagination={{ page, perPage: PER_PAGE, total: rows.length, onPageChange: setPage }} />
      </Card>
      {creating && <OpenDialog overview={overview} onClose={() => setCreating(false)} onOpened={(id) => { setCreating(false); setOpenId(id); }} />}
      {open && <InventoryDialog inventory={open} overview={overview} storeName={name(open.storeId)} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function OpenDialog({ overview, onClose, onOpened }: { overview: StoreOverview[]; onClose: () => void; onOpened: (id: string) => void }) {
  const { t } = useTranslation('stores');
  const [storeId, setStoreId] = useState('');
  const [note, setNote] = useState('');
  const save = useStoreMutation(stores.openInventory, { successTitle: t('done.inventoryOpen'), onDone: (r) => onOpened(r.id) });
  return (
    <ActionDialog open onClose={onClose} title={t('inventory.new')} description={t('inventory.newBody')} submitLabel={t('inventory.open')} pending={save.isPending} canSubmit={storeId !== ''} onSubmit={() => save.mutate({ storeId, note })}>
      <FormField label={t('field.store')} required>{(c) => <Select {...c} value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">{t('field.choose')}</option>{overview.filter((o) => o.store.active && hasStoreRight(overview, o.store.id, 'count')).map((o) => <option key={o.store.id} value={o.store.id}>{o.store.name}</option>)}</Select>}</FormField>
      <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

interface Added { key: number; itemId: string; lot: string; expiry: string; counted: string; reason: string }

function InventoryDialog({ inventory: inv, overview, storeName, onClose }: { inventory: Inventory; overview: StoreOverview[]; storeName: string; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const items = useItemChoices();
  const editable = inv.status === 'counting';
  const [counts, setCounts] = useState<Record<string, { counted: string; reason: string }>>(() => Object.fromEntries(inv.lines.filter((l) => !l.lotId.startsWith('new:')).map((l) => [l.lotId, { counted: l.counted === null ? '' : String(l.counted), reason: l.reason ?? '' }])));
  const [added, setAdded] = useState<Added[]>(() => inv.lines.filter((l) => l.lotId.startsWith('new:')).map((l, i) => ({ key: i + 1, itemId: l.itemId, lot: l.lotNumber, expiry: l.expiresAt ?? '', counted: String(l.counted ?? ''), reason: l.reason ?? '' })));
  const [sub, setSub] = useState<null | 'return' | 'cancel'>(null);
  const [reason, setReason] = useState('');
  const payload = useMemo(() => ({
    counts: Object.keys(counts).reduce<Record<string, { counted: number | null; reason: string }>>((acc, id) => {
      const c = counts[id]!;
      acc[id] = { counted: c.counted.trim() === '' ? null : parseNumberText(c.counted), reason: c.reason };
      return acc;
    }, {}),
    added: added.map((a) => ({ itemId: a.itemId, lotNumber: a.lot, expiresAt: a.expiry || null, counted: parseNumberText(a.counted), reason: a.reason })),
  }), [counts, added]);
  const complete = Object.values(payload.counts).every((c) => c.counted !== null && Number.isFinite(c.counted)) && payload.added.every((a) => a.itemId !== '' && a.lotNumber.trim() !== '' && Number.isFinite(a.counted));
  const gapsOk = inv.lines.filter((l) => !l.lotId.startsWith('new:')).every((l) => { const c = payload.counts[l.lotId]; return c?.counted !== null && c !== undefined && (c.counted === l.expected || c.reason.trim() !== ''); }) && payload.added.every((a) => a.counted === 0 || a.reason.trim() !== '');
  const finish = (): void => { setSub(null); setReason(''); onClose(); };
  const save = useStoreMutation(() => stores.saveCount(inv.id, payload), { successTitle: t('done.inventorySave') });
  const submit = useStoreMutation(async () => { await stores.saveCount(inv.id, payload); return stores.submitInventory(inv.id); }, { successTitle: t('done.inventorySubmit'), onDone: onClose });
  const approve = useStoreMutation(() => stores.approveInventory(inv.id), { successTitle: t('done.inventoryApprove'), onDone: onClose });
  const back = useStoreMutation(() => stores.returnInventory(inv.id, reason), { successTitle: t('done.inventoryReturn'), onDone: finish });
  const cancel = useStoreMutation(() => stores.cancelInventory(inv.id, reason), { successTitle: t('done.inventoryCancel'), onDone: finish });
  const exportXlsx = (): void => {
    const head = [t('field.item'), t('field.lot'), t('field.expiry'), t('inventory.expected'), t('inventory.counted'), t('inventory.gap'), t('field.reason')];
    const body = inv.lines.map((l) => [l.label, l.lotNumber, l.expiresAt ?? '', l.expected, l.counted ?? '', l.counted === null ? '' : difference(l), l.reason ?? '']);
    downloadBytes(`${inv.number}.xlsx`, buildXlsx(inv.number, [head, ...body]), XLSX_MIME);
  };
  const gap = (l: { lotId: string; expected: number }): number | null => { const c = counts[l.lotId]; if (!c || c.counted.trim() === '') return null; const n = parseNumberText(c.counted); return Number.isFinite(n) ? Math.round((n - l.expected) * 100) / 100 : null; };
  return (
    <>
      <Dialog open onClose={onClose} wide="full" title={`${inv.number} — ${storeName}`} description={t(`inventory.hint.${inv.status}`)}
        footer={<>
          <Button variant="outline" onClick={exportXlsx}>{t('stock.export')}</Button>
          <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
          {(inv.status === 'counting' || inv.status === 'submitted') && <StoreCan overview={overview} storeId={inv.storeId} right="count"><Button variant="outline" onClick={() => setSub('cancel')}>{t('inventory.cancel')}</Button></StoreCan>}
          {editable && <StoreCan overview={overview} storeId={inv.storeId} right="count"><Button variant="outline" loading={save.isPending} onClick={() => save.mutate(undefined)}>{t('inventory.save')}</Button></StoreCan>}
          {editable && <StoreCan overview={overview} storeId={inv.storeId} right="count"><Button loading={submit.isPending} disabled={!complete || !gapsOk} onClick={() => submit.mutate(undefined)}>{t('inventory.submit')}</Button></StoreCan>}
          {inv.status === 'submitted' && <StoreCan overview={overview} storeId={inv.storeId} right="validateCount"><Button variant="outline" onClick={() => setSub('return')}>{t('inventory.return')}</Button></StoreCan>}
          {inv.status === 'submitted' && <StoreCan overview={overview} storeId={inv.storeId} right="validateCount"><Button loading={approve.isPending} onClick={() => approve.mutate(undefined)}>{t('inventory.approve')}</Button></StoreCan>}
        </>}>
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2"><InvBadge status={inv.status} /><span className="text-muted-foreground">{inv.openedBy} · {f.dateTime(inv.openedAt)}</span></p>
          {inv.note && <p className="whitespace-pre-line text-muted-foreground">{inv.note}</p>}
          {inv.lines.every((l) => l.lotId.startsWith('new:')) && <p role="note" className="rounded-lg border border-dashed p-4 text-muted-foreground">{t('inventory.emptyCount')}</p>}
          <div className="max-h-[50vh] overflow-auto" hidden={inv.lines.every((l) => l.lotId.startsWith('new:'))}>
            <table className="w-full">
              <caption className="sr-only">{t('tabs.inventories')}</caption>
              <thead className="sticky top-0 bg-surface text-xs text-muted-foreground"><tr><th className="p-2 text-start">{t('field.item')}</th><th className="p-2 text-start">{t('field.lot')}</th><th className="p-2 text-end">{t('inventory.expected')}</th><th className="w-28 p-2 text-end">{t('inventory.counted')}</th><th className="p-2 text-end">{t('inventory.gap')}</th><th className="p-2 text-start">{t('field.reason')}</th></tr></thead>
              <tbody>
                {inv.lines.filter((l) => !l.lotId.startsWith('new:')).map((l) => {
                  const c = counts[l.lotId] ?? { counted: '', reason: '' };
                  const g = editable ? gap(l) : difference(l);
                  return (
                    <tr key={l.lotId} className="border-t border-border align-top">
                      <td className="p-2 font-medium">{l.label}</td>
                      <td className="p-2">{l.lotNumber}{l.expiresAt ? <span className="block text-xs text-muted-foreground">{f.date(l.expiresAt)}</span> : null}</td>
                      <td className="p-2 text-end tabular-nums">{f.number(l.expected)}</td>
                      <td className="p-2 text-end">{editable ? <NumberInput aria-label={`${t('inventory.counted')} ${l.label} ${l.lotNumber}`} decimal value={c.counted} onValueChange={(v) => setCounts((all) => ({ ...all, [l.lotId]: { ...c, counted: v } }))} className="text-end" /> : <span className="tabular-nums">{l.counted === null ? '—' : f.number(l.counted)}</span>}</td>
                      <td className={`p-2 text-end tabular-nums ${g ? (g < 0 ? 'text-danger-ink' : 'text-success-ink') : ''}`}>{g === null ? '' : `${g > 0 ? '+' : ''}${f.number(g)}`}</td>
                      <td className="p-2">{editable ? (g ? <Input aria-label={`${t('field.reason')} ${l.label} ${l.lotNumber}`} value={c.reason} onChange={(e) => setCounts((all) => ({ ...all, [l.lotId]: { ...c, reason: e.target.value } }))} /> : null) : l.reason ?? ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(editable || added.length > 0) && (
            <div className="space-y-2">
              <h3 className="font-medium">{t('inventory.found')}</h3>
              <p className="text-xs text-muted-foreground">{t('inventory.foundHint')}</p>
              {added.map((a) => (
                <div key={a.key} className="grid items-end gap-2 sm:grid-cols-[1.4fr_1fr_9rem_6rem_1.2fr_auto]">
                  <FormField label={t('field.item')}>{(c) => editable ? <Autocomplete<ItemChoice> {...c} items={items.data ?? []} value={a.itemId} onChange={(v) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, itemId: v } : x)))} getKey={(i) => i.id} getLabel={(i) => i.label} getSearch={(i) => `${i.label} ${i.code}`} emptyText={t('item.noMatch')} placeholder={t('item.search')} /> : <span>{(items.data ?? []).find((i) => i.id === a.itemId)?.label ?? a.itemId}</span>}</FormField>
                  <FormField label={t('field.lot')}>{(c) => <Input {...c} disabled={!editable} value={a.lot} onChange={(e) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, lot: e.target.value } : x)))} />}</FormField>
                  <FormField label={t('field.expiry')}>{(c) => <DateField {...c} disabled={!editable} value={a.expiry} onChange={(e) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, expiry: e.target.value } : x)))} />}</FormField>
                  <FormField label={t('inventory.counted')}>{(c) => <NumberInput {...c} decimal disabled={!editable} value={a.counted} onValueChange={(v) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, counted: v } : x)))} />}</FormField>
                  <FormField label={t('field.reason')}>{(c) => <Input {...c} disabled={!editable} value={a.reason} onChange={(e) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, reason: e.target.value } : x)))} />}</FormField>
                  {editable && <Button variant="ghost" size="sm" aria-label={t('transfer.removeLine')} onClick={() => setAdded((all) => all.filter((x) => x.key !== a.key))}><Trash2 className="size-4" /></Button>}
                </div>
              ))}
              {editable && <Button variant="outline" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setAdded((all) => [...all, { key: Math.max(0, ...all.map((x) => x.key)) + 1, itemId: '', lot: '', expiry: '', counted: '', reason: '' }])}>{t('inventory.addFound')}</Button>}
            </div>
          )}
          {editable && (!complete || !gapsOk) && <p role="note" className="text-xs text-muted-foreground">{t('inventory.submitHint')}</p>}
          {inv.cancellation && <p className="text-xs">{t('inventory.cancelledBy', { who: inv.cancellation.by, reason: inv.cancellation.reason })}</p>}
        </div>
      </Dialog>
      <ActionDialog open={sub !== null} onClose={() => { setSub(null); setReason(''); }} title={sub === 'return' ? t('inventory.returnTitle') : t('inventory.cancelTitle')} submitLabel={sub === 'return' ? t('inventory.return') : t('inventory.cancel')} tone="danger"
        pending={back.isPending || cancel.isPending} canSubmit={reason.trim() !== ''} onSubmit={() => (sub === 'return' ? back.mutate(undefined) : cancel.mutate(undefined))}>
        <FormField label={t('field.reason')} required>{(c) => <Input {...c} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
      </ActionDialog>
    </>
  );
}
