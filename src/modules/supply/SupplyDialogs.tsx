import { Plus, Trash2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { DateField, Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { parseNumberText } from '@/utils/numbers';
import { ActionDialog } from '../finance/ActionDialog';
import { useMoney } from '../finance/use-finance';
import { referenceFromApi } from '../_shared/reference-data';
import { apiExpenses } from '../expenses/expenses-api';
import { costToMinor } from '../stores/cost-input';

import { useStoreMutation, useSuppliers } from '../stores/use-stores';
import { estimatedTotal, withGrants, type Grants, type SupplyRequest } from './supply-rules';
import { supplyApi } from './supply-api';
import { supplySource as supply } from './supply-source';
import type { SupplyItemChoice, SupplySetup, SupplyUnitChoice } from './supply-service';

/** Demande d'approvisionnement : le service, la destination, l'objet et les articles demandés. */
/** Au-delà de ce nombre d'unités, le service demandeur se choisit par recherche plutôt que dans une liste déroulante. */
const UNIT_SEARCH_FROM = 12;

export function RequestDialog({ setup, onClose }: { setup: SupplySetup; onClose: () => void }) {
  const { t } = useTranslation('supply');
  const [unitId, setUnitId] = useState('');
  const [toStoreId, setToStoreId] = useState('');
  const [subject, setSubject] = useState('');
  const [neededBy, setNeededBy] = useState('');
  const [lines, setLines] = useState<{ key: number; itemId: string; qty: string; price: string }[]>([{ key: 1, itemId: '', qty: '', price: '' }]);
  const money = useMoney();
  const save = useStoreMutation(supply.create, { successTitle: t('done.create'), onDone: onClose });
  const patch = (key: number, change: Partial<{ itemId: string; qty: string; price: string }>): void => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const parsed = lines.map((l) => { const unitPrice = costToMinor(l.price); return { itemId: l.itemId, quantity: parseNumberText(l.qty), ...(unitPrice !== undefined ? { unitPrice } : {}) }; });
  const total = parsed.reduce((s, l) => s + Math.round((l.unitPrice ?? 0) * (l.quantity > 0 ? l.quantity : 0)), 0);
  const priced = parsed.every((l) => l.unitPrice !== undefined);
  const unitRequired = setup.units.length > 0;   // tant que la structure n'existe pas, la demande se fait sans service
  const ok = (unitId !== '' || !unitRequired) && toStoreId !== '' && subject.trim() !== '' && parsed.every((l) => l.itemId !== '' && l.quantity > 0);
  const pickUnit = (id: string): void => { setUnitId(id); const own = setup.stores.find((s) => s.unitId === id); if (own && toStoreId === '') setToStoreId(own.id); };
  return (
    <ActionDialog open onClose={onClose} title={t('create.title')} description={t('create.body')} submitLabel={t('create.submit')} pending={save.isPending} canSubmit={ok} wide="full"
      onSubmit={() => save.mutate({ unitId, toStoreId, subject, ...(neededBy ? { neededBy } : {}), lines: parsed })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('field.service')} required={unitRequired} hint={unitRequired ? undefined : t('field.noUnit')}>
          {(c) => setup.units.length > UNIT_SEARCH_FROM
            ? <Autocomplete<SupplyUnitChoice> {...c} items={setup.units} value={unitId} onChange={pickUnit} getKey={(x) => x.id} getLabel={(x) => x.name} getSearch={(x) => `${x.name} ${x.path ?? ''}`} emptyText={t('field.noUnitMatch')} placeholder={t('field.searchUnit')} maxResults={10}
                renderOption={(x) => <span className="block"><span>{x.name}</span>{x.path ? <span className="block text-xs text-muted-foreground">{x.path}</span> : null}</span>} />
            : <Select {...c} value={unitId} onChange={(e) => pickUnit(e.target.value)}><option value="">{t('field.choose')}</option>{setup.units.map((x) => <option key={x.id} value={x.id}>{x.path ? `${x.name} (${x.path})` : x.name}</option>)}</Select>}
        </FormField>
        <FormField label={t('field.destination')} required hint={setup.stores.length === 0 ? t('field.noStore') : t('field.destinationHint')}>{(c) => <Select {...c} value={toStoreId} onChange={(e) => setToStoreId(e.target.value)}><option value="">{t('field.choose')}</option>{setup.stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</FormField>
        <FormField label={t('field.subject')} required>{(c) => <Input {...c} value={subject} onChange={(e) => setSubject(e.target.value)} />}</FormField>
        <FormField label={t('field.neededBy')}>{(c) => <DateField {...c} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />}</FormField>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t('create.lines')}</p>
        {lines.map((l) => {
          const item = setup.items.find((i) => i.id === l.itemId);
          const taken = new Set(lines.filter((x) => x.key !== l.key).map((x) => x.itemId));
          return (
            <div key={l.key} className="grid items-start gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_8rem_9rem_9rem_auto]">
              <FormField label={t('field.item')} required>
                {(c) => <Autocomplete<SupplyItemChoice> {...c} items={setup.items.filter((i) => !taken.has(i.id))} value={l.itemId} onChange={(k) => patch(l.key, { itemId: k })} getKey={(i) => i.id} getLabel={(i) => i.label} getSearch={(i) => `${i.label} ${i.code}`} emptyText={t('field.noItem')} placeholder={t('field.searchItem')} />}
              </FormField>
              <FormField label={t('field.quantityIn', { unit: item?.unit || t('field.unitDefault') })} required>{(c) => <NumberInput {...c} decimal value={l.qty} onValueChange={(v) => patch(l.key, { qty: v })} />}</FormField>
              <FormField label={t('field.unitPrice', { unit: item?.unit || t('field.unitDefault') })} hint={t('field.priceOptional')}>{(c) => <NumberInput {...c} decimal value={l.price} onValueChange={(v) => patch(l.key, { price: v })} />}</FormField>
              <FormField label={t('field.lineTotal')}>{(c) => <Input {...c} readOnly tabIndex={-1} className="text-end tabular-nums" value={costToMinor(l.price) !== undefined && parseNumberText(l.qty) > 0 ? money(Math.round((costToMinor(l.price) ?? 0) * parseNumberText(l.qty))) : '—'} />}</FormField>
              <Button type="button" variant="ghost" size="sm" className="sm:mt-6" aria-label={t('create.removeLine')} disabled={lines.length === 1} leftIcon={<Trash2 className="size-4" />} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))} />
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setLines((all) => [...all, { key: Math.max(...all.map((x) => x.key)) + 1, itemId: '', qty: '', price: '' }])}>{t('create.addLine')}</Button>
        <p className="text-end text-base font-semibold">{t(priced ? 'create.total' : 'create.totalPartial', { total: money(total) })}</p>
      </div>
    </ActionDialog>
  );
}

/** Validation par le service demandeur : confirme le besoin avant la vérification logistique. */
export function ValidateDialog({ request, onClose }: { request: SupplyRequest; onClose: () => void }) {
  const { t } = useTranslation('supply');
  const [note, setNote] = useState('');
  const save = useStoreMutation(supplyApi.validate, { successTitle: t('done.validate'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('validate.title', { number: request.number })} description={t('validate.body', { unit: request.unitName ?? '' })} submitLabel={t('validate.submit')} pending={save.isPending} canSubmit
      onSubmit={() => save.mutate({ id: request.id, ...(note.trim() ? { note } : {}) })}>
      <ul className="space-y-1 text-sm">{request.lines.map((l) => <li key={l.itemId}>{l.label} — {l.requested} {l.unit}</li>)}</ul>
      <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

/** Vérification logistique : quantité accordée par article (0 = refusé) et prix estimé facultatif. */
export function CheckDialog({ request, onClose }: { request: SupplyRequest; onClose: () => void }) {
  const { t } = useTranslation('supply');
  const money = useMoney();
  const [rows, setRows] = useState<Record<string, { granted: string; price: string }>>(() => Object.fromEntries(request.lines.map((l) => [l.itemId, { granted: String(l.requested), price: l.estimate !== undefined ? String(l.estimate / 100) : '' }])));
  const [note, setNote] = useState('');
  const save = useStoreMutation(supply.check, { successTitle: t('done.check'), onDone: onClose });
  const grants: Grants = Object.fromEntries(request.lines.map((l) => { const r = rows[l.itemId]!; const est = costToMinor(r.price); return [l.itemId, { granted: parseNumberText(r.granted), ...(est !== undefined ? { estimate: est } : {}) }]; }));
  // Le prix manquant n'éteint pas le bouton : le service refuse et le message reste affiché dans la fenêtre.
  const ok = request.lines.every((l) => { const g = grants[l.itemId]!; return g.granted >= 0 && g.granted <= l.requested ; }) && request.lines.some((l) => grants[l.itemId]!.granted > 0);
  const est = estimatedTotal(withGrants(request.lines, grants));
  const set = (id: string, change: Partial<{ granted: string; price: string }>): void => setRows((all) => ({ ...all, [id]: { ...all[id]!, ...change } }));
  return (
    <ActionDialog open onClose={onClose} title={t('check.title', { number: request.number })} description={t('check.body')} submitLabel={t('check.submit')} pending={save.isPending} canSubmit={ok} wide="full"
      onSubmit={() => save.mutate({ id: request.id, grants, ...(note.trim() ? { note } : {}) })}>
      {request.lines.map((l) => (
        <div key={l.itemId} className="grid items-start gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_9rem_11rem]">
          <p className="text-sm sm:pt-6"><span className="font-medium">{l.label}</span><br /><span className="text-muted-foreground">{t('check.asked', { qty: l.requested, unit: l.unit })}</span></p>
          <FormField label={t('check.granted')} required>{(c) => <NumberInput {...c} decimal value={rows[l.itemId]!.granted} onValueChange={(v) => set(l.itemId, { granted: v })} />}</FormField>
          <FormField label={t('check.estimate', { unit: l.unit })} required={parseNumberText(rows[l.itemId]!.granted) > 0} hint={t('check.estimateHint')}>{(c) => <NumberInput {...c} decimal value={rows[l.itemId]!.price} onValueChange={(v) => set(l.itemId, { price: v })} />}</FormField>
        </div>
      ))}
      <p className="text-end text-base font-semibold">{t(est.complete ? 'check.total' : 'check.totalPartial', { total: money(est.amount) })}</p>
      <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

/** Approbation : montant autorisé (proposé d'après le total estimé quand il est complet). */
export function ApproveDialog({ request, onClose }: { request: SupplyRequest; onClose: () => void }) {
  const { t } = useTranslation('supply');
  const money = useMoney();
  const est = estimatedTotal(request.lines);
  const [amount, setAmount] = useState(est.complete ? String(est.amount / 100) : '');
  const [note, setNote] = useState('');
  // API : la depense nait a l'approbation, avec sa categorie (compte de depense) choisie ici par l'approbateur.
  const { activeFacilityId } = usePreferences();
  const apiMode = referenceFromApi();
  const [accountId, setAccountId] = useState('');
  const accounts = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'stores', 'supply', 'expense-accounts'), queryFn: apiExpenses.accounts, enabled: apiMode, staleTime: 60_000 });
  const save = useStoreMutation(supply.approve, { successTitle: t('done.approve'), onDone: onClose });
  const minor = costToMinor(amount);
  const ok = minor !== undefined && minor > 0 && (!apiMode || accountId !== '');
  return (
    <ActionDialog open onClose={onClose} title={t('approve.title', { number: request.number })} description={t('approve.body')} submitLabel={t('approve.submit')} pending={save.isPending} canSubmit={ok}
      onSubmit={() => save.mutate({ id: request.id, authorized: minor!, ...(apiMode && accountId ? { accountId } : {}), ...(note.trim() ? { note } : {}) })}>
      <ul className="space-y-1 text-sm">{request.lines.filter((l) => (l.granted ?? 0) > 0).map((l) => <li key={l.itemId}>{l.label} — {l.granted} {l.unit}{l.estimate !== undefined ? ` × ${money(l.estimate)}` : ''}</li>)}</ul>
      <p className="text-sm font-medium">{t(est.complete ? 'check.total' : 'check.totalPartial', { total: money(est.amount) })}</p>
      {!est.complete && <p role="alert" className="text-sm text-danger">{t('approve.pricesMissing')}</p>}
      <FormField label={t('approve.amount')} required hint={t('approve.amountHint')}>{(c) => <NumberInput {...c} decimal value={amount} onValueChange={setAmount} />}</FormField>
      {apiMode && (
        <FormField label={t('approve.account')} required hint={accounts.isSuccess && (accounts.data ?? []).length === 0 ? t('approve.noAccount') : t('approve.accountHint')}>
          {(c) => <Select {...c} value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">{t('field.choose')}</option>{(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}
        </FormField>
      )}
      <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

/** Refus ou annulation : le motif est obligatoire. */
export function CloseDialog({ request, mode, onClose }: { request: SupplyRequest; mode: 'reject' | 'cancel'; onClose: () => void }) {
  const { t } = useTranslation('supply');
  const [reason, setReason] = useState('');
  const save = useStoreMutation(mode === 'reject' ? supply.reject : supply.cancel, { successTitle: t(`done.${mode}`), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t(`${mode}.title`, { number: request.number })} description={t(`${mode}.body`)} submitLabel={t(`${mode}.submit`)} tone="danger" pending={save.isPending} canSubmit={reason.trim() !== ''}
      onSubmit={() => save.mutate({ id: request.id, reason })}>
      <FormField label={t('field.reason')} required>{(c) => <Input {...c} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

/** Réception : seules les lignes accordées ; prix de revient réel par article (0 = don) ; la dépense du service en découle. */
export function ReceiveSupplyDialog({ request, onClose }: { request: SupplyRequest; onClose: () => void }) {
  const { t } = useTranslation('supply');
  const money = useMoney();
  const suppliers = useSuppliers();
  const granted = request.lines.filter((l) => (l.granted ?? 0) > 0);
  const [lot, setLot] = useState(request.number);
  const [reference, setReference] = useState('');
  const [supplierId, setSupplierId] = useState('');
  // API : la dépense a été créée à l'approbation et le prix est celui du devis approuvé : la réception ne change ni l'un ni l'autre.
  const apiMode = referenceFromApi();
  const [rows, setRows] = useState<Record<string, { qty: string; price: string; expiry: string }>>(() => Object.fromEntries(granted.map((l) => [l.itemId, { qty: String(l.granted), price: l.estimate !== undefined ? String(l.estimate / 100) : '', expiry: '' }])));
  const set = (id: string, change: Partial<{ qty: string; price: string; expiry: string }>): void => setRows((all) => ({ ...all, [id]: { ...all[id]!, ...change } }));
  const save = useStoreMutation(supply.receive, { successTitle: t('done.receive'), onDone: onClose });
  const parsed = granted.map((l) => { const r = rows[l.itemId]!; return { itemId: l.itemId, quantity: parseNumberText(r.qty), unitCost: costToMinor(r.price), expiresAt: r.expiry || null }; }).filter((l) => l.quantity > 0);
  const ok = lot.trim() !== '' && parsed.length > 0 && parsed.every((l) => l.unitCost !== undefined) && granted.every((l) => parseNumberText(rows[l.itemId]!.qty) <= (l.granted ?? 0));
  const total = parsed.reduce((s, l) => s + Math.round((l.unitCost ?? 0) * l.quantity), 0);
  const over = request.approved ? total > request.approved.authorized : false;
  return (
    <ActionDialog open onClose={onClose} title={t('receive.title', { number: request.number })} description={t('receive.body', { store: request.toStoreName })} submitLabel={t('receive.submit')} pending={save.isPending} canSubmit={ok && !over} wide="full"
      onSubmit={() => save.mutate({ id: request.id, lotNumber: lot, ...(reference.trim() ? { reference } : {}), ...(supplierId ? { supplierId } : {}), lines: parsed.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost!, expiresAt: l.expiresAt })) })}>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label={t('receive.lot')} required hint={t('receive.lotHint')}>{(c) => <Input {...c} value={lot} onChange={(e) => setLot(e.target.value)} />}</FormField>
        <FormField label={t('receive.reference')} hint={t('receive.referenceHint')}>{(c) => <Input {...c} value={reference} onChange={(e) => setReference(e.target.value)} />}</FormField>
        <FormField label={t('receive.supplier')}>{(c) => <Select {...c} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">{t('receive.noSupplier')}</option>{(suppliers.data ?? []).filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</FormField>
      </div>
      {granted.map((l) => (
        <div key={l.itemId} className="space-y-2 rounded-lg border p-3">
          <p className="text-sm"><span className="font-medium">{l.label}</span> <span className="text-muted-foreground">{t('receive.grantedOf', { qty: l.granted, unit: l.unit })}</span></p>
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label={t('receive.qty', { unit: l.unit })} required>{(c) => <NumberInput {...c} decimal value={rows[l.itemId]!.qty} onValueChange={(v) => set(l.itemId, { qty: v })} />}</FormField>
            <FormField label={t('receive.price', { unit: l.unit })} required hint={t(apiMode ? 'receive.priceLocked' : 'receive.priceHint')}>{(c) => <NumberInput {...c} decimal readOnly={apiMode} value={rows[l.itemId]!.price} onValueChange={(v) => set(l.itemId, { price: v })} />}</FormField>
            <FormField label={t('field.expiry')}>{(c) => <DateField {...c} value={rows[l.itemId]!.expiry} onChange={(e) => set(l.itemId, { expiry: e.target.value })} />}</FormField>
          </div>
        </div>
      ))}
      <div className="space-y-1 text-end text-sm">
        <p className="font-medium">{t('receive.total', { total: money(total) })}</p>
        {request.approved && <p className={over ? 'text-danger' : 'text-muted-foreground'}>{t(over ? 'receive.over' : 'receive.authorized', { amount: money(request.approved.authorized) })}</p>}
        <p className="text-muted-foreground">{apiMode && request.approved ? t('receive.expenseApproved', { amount: money(request.approved.authorized) }) : t('receive.expenseNote', { service: request.unitName ?? '' })}</p>
      </div>
    </ActionDialog>
  );
}
