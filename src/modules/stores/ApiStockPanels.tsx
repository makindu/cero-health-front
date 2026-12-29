import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateField, Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { DataTable, type Column } from '@/components/tables/data-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { parseNumberText } from '@/utils/numbers';
import { apiDeposits, type StockItemHit } from '../administration/deposits-api';
import { ActionDialog } from '../finance/ActionDialog';
import { useMoney } from '../finance/use-finance';
import { PatientPicker } from '../_shared/pickers';
import { fetchStaff } from '../_shared/reference-data';
import { maintenanceApi } from '../maintenance/maintenance-api';
import { costToMinor } from './cost-input';
import { apiStockOps, type InternalConsumption, type Purchase, type PurchaseInput } from './stock-ops-api';
import { todayIso } from './StockDialogs';
import { storesSource as stores } from './stores-source';
import { useStoreMutation } from './use-stores';

export const monthStart = (): string => `${todayIso().slice(0, 8)}01`;
export const newKey = (): string => globalThis.crypto.randomUUID();

export function useScope(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'stores', 'api', ...key);
}
export const useDeposits = () => useQuery({ queryKey: useScope('deposits'), queryFn: apiDeposits.list, staleTime: 30_000 });

/** Recherche d'un article à stock dans le catalogue ; renvoie l'article choisi. */
export function ItemPicker({ picked, onPick, base }: { picked: StockItemHit | null; onPick: (hit: StockItemHit | null) => void; base?: boolean }) {
  const { t } = useTranslation('stores');
  const [q, setQ] = useState('');
  const hits = useQuery({ queryKey: useScope('items', q), queryFn: () => apiDeposits.searchItems(q), enabled: q.trim().length >= 2 });
  const list = (hits.data ?? []).filter((h) => !base || !h.derived);
  if (picked) return <div className="flex items-center gap-2"><span className="text-sm font-medium">{picked.name} ({picked.unitLabel || picked.baseUnitLabel})</span><Button size="sm" variant="ghost" onClick={() => onPick(null)}>{t('api.change')}</Button></div>;
  return (
    <div className="space-y-1">
      <Input value={q} placeholder={t('api.searchItem')} onChange={(e) => setQ(e.target.value)} />
      {list.length > 0 && <ul className="max-h-40 overflow-auto rounded-md border border-border">{list.map((h) => <li key={h.id}><button type="button" className="w-full px-3 py-1.5 text-start text-sm hover:bg-surface-muted" onClick={() => onPick(h)}>{h.name} <span className="text-muted-foreground">({h.unitLabel || h.baseUnitLabel})</span></button></li>)}</ul>}
    </div>
  );
}

/* ───────── Achats ───────── */
export function ApiPurchasesPanel({ canRecord }: { canRecord: boolean }) {
  const { t } = useTranslation('stores');
  const money = useMoney();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIso);
  const [depositId, setDepositId] = useState('');
  const [creating, setCreating] = useState(false);
  const deposits = useDeposits();
  const list = useQuery({ queryKey: useScope('purchases', depositId, from, to), queryFn: () => apiStockOps.purchases({ depositId, from, to }), staleTime: 0 });
  const columns: Column<Purchase>[] = [
    { id: 'number', header: t('api.purchases.number'), primary: true, cell: (p) => <span className="font-medium">{p.number}</span> },
    { id: 'date', header: t('api.date'), cell: (p) => p.receivedOn },
    { id: 'deposit', header: t('api.deposit'), cell: (p) => p.depositName },
    { id: 'supplier', header: t('api.purchases.supplier'), cell: (p) => p.supplierName || '—' },
    { id: 'lot', header: t('api.purchases.lot'), cell: (p) => p.lotNumber },
    { id: 'total', header: t('api.purchases.total'), className: 'text-end', cell: (p) => money(p.totalMinor, p.currency || undefined) },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('api.deposit')}>{(c) => <Select {...c} value={depositId} onChange={(e) => setDepositId(e.target.value)}><option value="">{t('api.allDeposits')}</option>{(deposits.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
        <FormField label={t('purchases.from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</FormField>
        <FormField label={t('purchases.to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}</FormField>
        {canRecord && <Button className="ms-auto" leftIcon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t('api.purchases.new')}</Button>}
      </div>
      <Card><DataTable caption={t('tabs.purchases')} columns={columns} rows={list.data ?? []} getRowId={(p) => p.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('purchases.empty')} /></Card>
      {creating && <PurchaseForm deposits={deposits.data ?? []} onClose={() => setCreating(false)} />}
    </div>
  );
}

interface LineDraft { key: number; item: StockItemHit | null; quantity: string; cost: string; expiresAt: string }

function PurchaseForm({ deposits, onClose }: { deposits: { id: string; name: string; myLevel: string }[]; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [depositId, setDepositId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ key: 1, item: null, quantity: '', cost: '', expiresAt: '' }]);
  const suppliers = useQuery({ queryKey: useScope('suppliers'), queryFn: () => stores.suppliers() });
  const key = useRef(newKey());   // une même saisie rejouée (double clic, coupure) ne crée jamais deux achats
  const save = useStoreMutation((input: PurchaseInput) => apiStockOps.createPurchase(input, key.current), { successTitle: t('api.purchases.saved'), onDone: onClose });
  const patch = (k: number, p: Partial<LineDraft>): void => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const qty = (l: LineDraft): number => parseNumberText(l.quantity);
  const ok = depositId !== '' && lotNumber.trim() !== '' && lines.length > 0 && lines.every((l) => l.item !== null && Number.isInteger(qty(l)) && qty(l) > 0);
  const submit = (): void => save.mutate({
    depositId, supplierId, lotNumber, reference, note,
    lines: lines.map((l) => ({ itemId: l.item?.id ?? '', quantity: qty(l), unitCostMinor: costToMinor(l.cost), expiresAt: l.expiresAt })),
  });
  return (
    <ActionDialog open onClose={onClose} title={t('api.purchases.new')} description={t('api.purchases.intro')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={ok} wide="full" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('api.deposit')} required>{(c) => <Select {...c} value={depositId} onChange={(e) => setDepositId(e.target.value)}><option value="">{t('api.choose')}</option>{deposits.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
        <FormField label={t('api.purchases.supplier')}>{(c) => <Select {...c} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">{t('api.none')}</option>{(suppliers.data ?? []).filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</FormField>
        <FormField label={t('api.purchases.lot')} required>{(c) => <Input {...c} maxLength={40} value={lotNumber} onChange={(e) => setLotNumber(e.target.value)} />}</FormField>
        <FormField label={t('api.purchases.reference')}>{(c) => <Input {...c} value={reference} onChange={(e) => setReference(e.target.value)} />}</FormField>
      </div>
      <FormField label={t('api.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
      <div className="mt-3 space-y-3">
        {lines.map((l) => (
          <div key={l.key} className="grid items-end gap-2 rounded-md border border-border p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <FormField label={t('api.item')} required>{() => <ItemPicker picked={l.item} onPick={(item) => patch(l.key, { item })} />}</FormField>
            <FormField label={t('api.quantity')} required>{(c) => <NumberInput {...c} value={l.quantity} onValueChange={(v) => patch(l.key, { quantity: v })} />}</FormField>
            <FormField label={t('api.purchases.unitCost')}>{(c) => <NumberInput {...c} decimal maxDecimals={2} value={l.cost} onValueChange={(v) => patch(l.key, { cost: v })} />}</FormField>
            <FormField label={t('api.purchases.expiry')}>{(c) => <DateField {...c} value={l.expiresAt} min={todayIso()} onChange={(e) => patch(l.key, { expiresAt: e.target.value })} />}</FormField>
            <Button variant="ghost" aria-label={t('api.purchases.removeLine')} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <Button variant="outline" leftIcon={<Plus className="size-4" />} onClick={() => setLines((all) => [...all, { key: Math.max(...all.map((x) => x.key)) + 1, item: null, quantity: '', cost: '', expiresAt: '' }])}>{t('api.purchases.addLine')}</Button>
      </div>
    </ActionDialog>
  );
}

/* ───────── Consommations internes ───────── */
export function ApiConsumptionPanel({ canConsume }: { canConsume: boolean }) {
  const { t } = useTranslation('stores');
  const money = useMoney();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIso);
  const [motifId, setMotifId] = useState('');
  const [creating, setCreating] = useState(false);
  const motifs = useQuery({ queryKey: useScope('motifs'), queryFn: () => stores.motifs() });
  const list = useQuery({ queryKey: useScope('consumptions', motifId, from, to), queryFn: () => apiStockOps.consumptions({ motifId, from, to }), staleTime: 0 });
  const columns: Column<InternalConsumption>[] = [
    { id: 'day', header: t('api.date'), primary: true, cell: (c) => c.day },
    { id: 'deposit', header: t('api.deposit'), cell: (c) => c.depositName },
    { id: 'item', header: t('api.item'), cell: (c) => c.itemLabel },
    { id: 'qty', header: t('api.quantity'), className: 'text-end', cell: (c) => `${c.quantity} ${c.unit}` },
    { id: 'motif', header: t('api.consume.motif'), cell: (c) => c.motifName },
    { id: 'who', header: t('api.consume.beneficiary'), cell: (c) => c.beneficiary || '—' },
    { id: 'value', header: t('api.consume.value'), className: 'text-end', cell: (c) => (c.valueMinor === null ? '—' : money(c.valueMinor, c.currency || undefined)) },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('api.consume.motif')}>{(c) => <Select {...c} value={motifId} onChange={(e) => setMotifId(e.target.value)}><option value="">{t('consume.allMotifs')}</option>{(motifs.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}</FormField>
        <FormField label={t('purchases.from')}>{(c) => <DateField {...c} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}</FormField>
        <FormField label={t('purchases.to')}>{(c) => <DateField {...c} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}</FormField>
        {canConsume && <Button className="ms-auto" leftIcon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{t('api.consume.new')}</Button>}
      </div>
      <Card><DataTable caption={t('tabs.consumption')} columns={columns} rows={list.data ?? []} getRowId={(c) => c.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('api.consume.empty')} /></Card>
      {creating && <ConsumeForm onClose={() => setCreating(false)} />}
    </div>
  );
}

function ConsumeForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [depositId, setDepositId] = useState('');
  const [item, setItem] = useState<StockItemHit | null>(null);
  const [quantity, setQuantity] = useState('');
  const [motifId, setMotifId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [note, setNote] = useState('');
  const deposits = useDeposits();
  const motifs = useQuery({ queryKey: useScope('motifs'), queryFn: () => stores.motifs() });
  const motif = (motifs.data ?? []).find((m) => m.id === motifId);
  const staff = useQuery({ queryKey: useScope('staff'), queryFn: () => fetchStaff(), enabled: motif?.kind === 'staff', staleTime: 60_000 });
  const units = useQuery({ queryKey: useScope('departments'), queryFn: () => maintenanceApi.units(), enabled: motif?.kind === 'service', staleTime: 60_000 });
  const key = useRef(newKey());
  const save = useStoreMutation((input: Parameters<typeof apiStockOps.consume>[0]) => apiStockOps.consume(input, key.current), { successTitle: t('api.consume.saved'), onDone: onClose });
  const qty = parseNumberText(quantity);
  const who = motif?.kind === 'patient' ? patientId : motif?.kind === 'staff' ? staffId : motif?.kind === 'service' ? departmentId : 'none';
  const ok = depositId !== '' && item !== null && Number.isInteger(qty) && qty > 0 && motif !== undefined && who !== '';
  return (
    <ActionDialog open onClose={onClose} title={t('api.consume.new')} description={t('api.consume.intro')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={ok}
      onSubmit={() => save.mutate({ depositId, itemId: item?.id ?? '', quantity: qty, motifId, ...(motif?.kind === 'patient' ? { patientId } : {}), ...(motif?.kind === 'staff' ? { staffId } : {}), ...(motif?.kind === 'service' ? { departmentId } : {}), note })}>
      <FormField label={t('api.deposit')} required>{(c) => <Select {...c} value={depositId} onChange={(e) => setDepositId(e.target.value)}><option value="">{t('api.choose')}</option>{(deposits.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</FormField>
      <FormField label={t('api.item')} required>{() => <ItemPicker base picked={item} onPick={setItem} />}</FormField>
      <FormField label={t('api.quantity')} required hint={item ? item.baseUnitLabel || item.unitLabel : undefined}>{(c) => <NumberInput {...c} value={quantity} onValueChange={setQuantity} />}</FormField>
      <FormField label={t('api.consume.motif')} required>{(c) => <Select {...c} value={motifId} onChange={(e) => { setMotifId(e.target.value); setPatientId(''); setStaffId(''); setDepartmentId(''); }}><option value="">{t('api.choose')}</option>{(motifs.data ?? []).filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}</FormField>
      {motif?.kind === 'patient' && <FormField label={t('consume.patient')} required>{(c) => <PatientPicker {...c} value={patientId} onChange={setPatientId} />}</FormField>}
      {motif?.kind === 'staff' && <FormField label={t('api.consume.staff')} required>{(c) => <Select {...c} value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">{t('api.choose')}</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</FormField>}
      {motif?.kind === 'service' && <FormField label={t('api.consume.department')} required>{(c) => <Select {...c} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}><option value="">{t('api.choose')}</option>{(units.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}</FormField>}
      <FormField label={t('api.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}
