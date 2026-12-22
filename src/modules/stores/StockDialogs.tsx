import { FileText, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { DateField, Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/badge';
import { useFormatters } from '@/core/i18n/useFormatters';
import { parseNumberText } from '@/utils/numbers';
import { ActionDialog } from '../finance/ActionDialog';
import { ISSUE_REASONS, toBase, type ItemUnit, type MoveKind, type StoreLot } from './store-rules';
import { stores, type ItemChoice, type StockRow } from './store-service';
import { useMoney } from '../finance/use-finance';
import { costToMinor } from './cost-input';
import { useCard, useMotifs, useStaff, useStoreMutation, useSuppliers } from './use-stores';
import { PatientPicker } from '../_shared/pickers';
import { usePatients } from '../finance/use-finance';
import { useOrgSnapshot } from '../structure/use-structure';
import { PDF_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { cardBlocks, unitPriceOf } from './store-reports';
import { useStoreDocs } from './use-store-docs';

export const todayIso = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const MOVE_TONE: Record<MoveKind, 'success' | 'danger' | 'warning' | 'info' | 'neutral'> = { receive: 'success', issue: 'danger', adjust: 'warning', transferOut: 'info', transferIn: 'info', inventory: 'warning' };

/** Entrée de stock dans un magasin : plusieurs articles à la fois, sous un seul numéro de lot (bon de livraison). */
interface ReceiptLine { key: number; itemId: string; qty: string; factor: number; expiry: string; note: string; cost: string }

/** Unité proposée d'office à l'entrée : la plus grande (la boîte, le carton…), comme sur un bon de livraison. */
const biggest = (units: readonly ItemUnit[]): number => Math.max(1, ...units.map((u) => u.factor));
const baseLabel = (units: readonly ItemUnit[]): string => units.find((u) => u.factor === 1)?.label ?? '';

export function ReceiveDialog({ storeId, items, onClose }: { storeId: string; items: ItemChoice[]; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [lot, setLot] = useState('');
  const [lines, setLines] = useState<ReceiptLine[]>([{ key: 1, itemId: '', qty: '', factor: 1, expiry: '', note: '', cost: '' }]);
  const [supplierId, setSupplierId] = useState('');
  const suppliers = useSuppliers();
  const money = useMoney();
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const save = useStoreMutation(stores.receiveMany, { successTitle: t('done.receive'), onDone: onClose });
  const patch = (key: number, change: Partial<ReceiptLine>): void => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const parsed = lines.map((l) => { const unitCost = costToMinor(l.cost); return { itemId: l.itemId, quantity: parseNumberText(l.qty), factor: l.factor, expiresAt: l.expiry || null, note: l.note, ...(unitCost !== undefined ? { unitCost } : {}) }; });
  // Le prix est facultatif (vide = inconnu, 0 = don) : une valeur inconnue reste affichée « — », jamais un faux zéro.
  const ok = lot.trim() !== '' && parsed.every((l) => l.itemId !== '' && l.quantity > 0) && new Set(parsed.map((l) => l.itemId)).size === parsed.length;
  const total = parsed.reduce((s, l) => s + Math.round((l.unitCost ?? 0) * (l.quantity > 0 ? l.quantity : 0)), 0);
  return (
    <ActionDialog open onClose={onClose} title={t('receive.title')} description={t('receive.body')} submitLabel={t('receive.submit')} pending={save.isPending} canSubmit={ok} wide="full"
      onSubmit={() => save.mutate({ storeId, lotNumber: lot, reference, note, ...(supplierId ? { supplierId } : {}), lines: parsed })}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={t('field.lot')} required hint={t('receive.lotHint')}>{(c) => <Input {...c} value={lot} onChange={(e) => setLot(e.target.value)} />}</FormField>
        <FormField label={t('field.reference')} hint={t('field.referenceHint')}>{(c) => <Input {...c} value={reference} onChange={(e) => setReference(e.target.value)} />}</FormField>
        <FormField label={t('receive.supplier')} hint={t('receive.supplierHint')}>
          {(c) => <Autocomplete<{ id: string; name: string }> {...c} items={(suppliers.data ?? []).filter((x) => x.active)} value={supplierId} onChange={(k) => setSupplierId(k)} getKey={(x) => x.id} getLabel={(x) => x.name} getSearch={(x) => x.name} emptyText={t('receive.noSupplier')} placeholder={t('receive.supplierPlaceholder')} />}
        </FormField>
        <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t('receive.lines')}</p>
        {lines.map((l) => {
          const item = items.find((i) => i.id === l.itemId);
          const taken = new Set(lines.filter((x) => x.key !== l.key).map((x) => x.itemId));
          return (
            <div key={l.key} className="space-y-3 rounded-lg border p-3">
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <FormField label={t('field.item')} required>
                    {(c) => <Autocomplete<ItemChoice> {...c} items={items.filter((i) => !taken.has(i.id))} value={l.itemId} onChange={(k, it) => patch(l.key, { itemId: k, factor: it ? biggest(it.units) : 1 })} getKey={(i) => i.id} getLabel={(i) => i.label} getSearch={(i) => `${i.label} ${i.code}`} emptyText={t('item.noMatch')} placeholder={t('item.search')} />}
                  </FormField>
                </div>
                <Button type="button" variant="ghost" size="sm" aria-label={t('receive.removeLine')} disabled={lines.length === 1} leftIcon={<Trash2 className="size-4" />} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}><span className="hidden sm:inline">{t('receive.removeLine')}</span></Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label={t('field.quantity')} required hint={item && l.factor !== 1 && parseNumberText(l.qty) > 0 ? t('field.equals', { qty: toBase(parseNumberText(l.qty), l.factor), unit: baseLabel(item.units) }) : undefined}>{(c) => <NumberInput {...c} decimal value={l.qty} onValueChange={(v) => patch(l.key, { qty: v })} />}</FormField>
                <FormField label={t('field.unit')}>
                  {(c) => (
                    <Select {...c} value={String(l.factor)} disabled={!item || item.units.length <= 1} onChange={(e) => patch(l.key, { factor: Number(e.target.value) })}>
                      {(item?.units ?? [{ label: '', factor: 1 }]).map((u) => <option key={u.factor} value={u.factor}>{u.label || t('field.unitDefault')}{u.factor !== 1 ? ` (${u.factor} ${baseLabel(item?.units ?? [])})` : ''}</option>)}
                    </Select>
                  )}
                </FormField>
                <FormField label={t('field.expiry')}>{(c) => <DateField {...c} value={l.expiry} onChange={(e) => patch(l.key, { expiry: e.target.value })} />}</FormField>
                <FormField label={t('receive.unitCost', { unit: item?.units.find((x) => x.factor === l.factor)?.label || t('field.unitDefault') })} hint={costToMinor(l.cost) !== undefined && parseNumberText(l.qty) > 0 ? t('receive.lineTotal', { total: money(Math.round((costToMinor(l.cost) ?? 0) * parseNumberText(l.qty))) }) : t('receive.costHint')}>{(c) => <NumberInput {...c} decimal value={l.cost} onValueChange={(v) => patch(l.key, { cost: v })} />}</FormField>
              </div>
              <FormField label={t('field.note')}>{(c) => <Input {...c} value={l.note} placeholder={t('receive.lineNote')} onChange={(e) => patch(l.key, { note: e.target.value })} />}</FormField>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setLines((all) => [...all, { key: Math.max(...all.map((x) => x.key)) + 1, itemId: '', qty: '', factor: 1, expiry: '', note: '', cost: '' }])}>{t('receive.addLine')}</Button>
        {total > 0 && <p className="text-end text-sm font-medium">{t('receive.total', { total: money(total) })}</p>}
      </div>
    </ActionDialog>
  );
}

/** Sortie manuelle d'un lot (casse, péremption, perte, consommation interne…) : motif obligatoire. */
export function IssueDialog({ storeId, lot, label, unit, units, earlier, onClose }: { storeId: string; lot: StoreLot; label: string; unit: string; units: ItemUnit[]; earlier: StoreLot[]; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [qty, setQty] = useState('');
  const [factor, setFactor] = useState(1);
  const [confirmEarlier, setConfirmEarlier] = useState(false);
  const f = useFormatters();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const save = useStoreMutation(stores.issue, { successTitle: t('done.issue'), onDone: onClose });
  const consume = useStoreMutation(stores.consume, { successTitle: t('done.consume'), onDone: onClose });
  const motifs = useMotifs();
  const staff = useStaff();
  const patients = usePatients();
  const org = useOrgSnapshot();
  const money = useMoney();
  const [motifId, setMotifId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [unitId, setUnitId] = useState('');
  const internal = reason === 'consumption';
  const motif = (motifs.data ?? []).find((m) => m.id === motifId);
  const beneficiaryOk = !internal || (motif !== undefined && (motif.kind !== 'patient' || patientId !== '') && (motif.kind !== 'staff' || staffId !== ''));
  const quantity = parseNumberText(qty);
  const inBase = toBase(quantity, factor);
  return (
    <ActionDialog open onClose={onClose} title={t('issue.title', { item: label })} description={t('issue.body', { lot: lot.lotNumber, qty: lot.quantity, unit })} submitLabel={t('issue.submit')} tone="danger" pending={save.isPending || consume.isPending}
      canSubmit={quantity > 0 && inBase <= lot.quantity && reason !== '' && (reason !== 'other' || detail.trim() !== '') && beneficiaryOk && (earlier.length === 0 || confirmEarlier)}
      onSubmit={() => (internal
        ? consume.mutate({ storeId, lotId: lot.id, quantity, factor, motifId, note: detail, confirmEarlier, ...(motif?.kind === 'patient' ? { patientId, patientName: (patients.data ?? []).find((p) => p.id === patientId)?.fullName ?? patientId } : {}), ...(motif?.kind === 'staff' ? { staffId } : {}), ...(motif?.kind === 'service' && unitId ? { unitId } : {}) })
        : save.mutate({ storeId, lotId: lot.id, quantity, factor, reason, detail, confirmEarlier }))}>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label={t('field.quantity')} required hint={factor !== 1 && quantity > 0 ? t('field.equals', { qty: inBase, unit: baseLabel(units) }) : undefined}>{(c) => <NumberInput {...c} decimal value={qty} onValueChange={setQty} />}</FormField>
        <FormField label={t('field.unit')}>
          {(c) => (
            <Select {...c} value={String(factor)} disabled={units.length <= 1} onChange={(e) => setFactor(Number(e.target.value))}>
              {(units.length > 0 ? units : [{ label: unit, factor: 1 }]).map((u) => <option key={u.factor} value={u.factor}>{u.label || t('field.unitDefault')}{u.factor !== 1 ? ` (${u.factor} ${baseLabel(units)})` : ''}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={t('field.reason')} required>
          {(c) => (
            <Select {...c} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">{t('field.choose')}</option>
              {ISSUE_REASONS.map((r) => <option key={r} value={r}>{t(`issue.reason.${r}`)}</option>)}
            </Select>
          )}
        </FormField>
      </div>
      {internal && (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t('consume.motif')} required>
            {(c) => <Select {...c} value={motifId} onChange={(e) => { setMotifId(e.target.value); setPatientId(''); setStaffId(''); setUnitId(''); }}><option value="">{t('field.choose')}</option>{(motifs.data ?? []).filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}
          </FormField>
          {motif?.kind === 'patient' && <FormField label={t('consume.patient')} required hint={t('consume.patientHint')}>{(c) => <PatientPicker {...c} value={patientId} onChange={setPatientId} />}</FormField>}
          {motif?.kind === 'staff' && (
            <FormField label={t('consume.staff')} required hint={motif.ceiling ? t('consume.ceilingHint', { amount: money(motif.ceiling.amount), period: t(`consume.period.${motif.ceiling.period}`) }) : undefined}>
              {(c) => <Select {...c} value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">{t('field.choose')}</option>{(staff.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
            </FormField>
          )}
          {motif?.kind === 'service' && (
            <FormField label={t('consume.service')} hint={t('consume.serviceHint')}>
              {(c) => <Select {...c} value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">{t('consume.storeService')}</option>{(org.data?.units ?? []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
            </FormField>
          )}
        </div>
      )}
      {reason !== '' && <FormField label={t('field.detail')} required={reason === 'other'}>{(c) => <Input {...c} value={detail} onChange={(e) => setDetail(e.target.value)} />}</FormField>}
      {earlier.length > 0 && (
        <div role="alert" className="space-y-2 rounded-lg border border-warning bg-card p-3 text-sm">
          <p className="font-medium text-warning-ink">{t('issue.fefoTitle')}</p>
          <p>{t('issue.fefoBody', { lots: earlier.map((l) => `${l.lotNumber} (${f.date(l.expiresAt!)})`).join(', ') })}</p>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={confirmEarlier} onChange={(e) => setConfirmEarlier(e.target.checked)} />{t('issue.fefoConfirm')}</label>
        </div>
      )}
    </ActionDialog>
  );
}

/** Fiche de stock : tous les mouvements d'un article dans le magasin, avec le solde après chaque ligne. */
export function CardDialog({ storeId, storeName, row, onClose }: { storeId: string; storeName: string; row: StockRow; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const money = useMoney();
  const docs = useStoreDocs();
  const card = useCard(storeId, row.itemId);
  const rows = card.data?.rows ?? [];
  const print = (): void => {
    if (!card.data) return;
    const labels = docs.cardLabels();
    const blocks = cardBlocks({ itemLabel: row.label, itemCode: row.code, storeName, location: row.location, alarm: row.alarm, max: row.max, unit: row.unit, rows: card.data.rows, expiries: card.data.expiries }, labels);
    downloadBytes(safeFilename(`${t('doc.cardFile')}-${row.code || row.itemId}`, 'pdf', todayIso()), buildDocumentPdf(blocks, docs.meta(labels.title, `${labels.title} ${row.label}`)), PDF_MIME);
  };
  return (
    <Dialog open onClose={onClose} wide="full" title={t('card.title', { item: row.label })} description={t('card.body', { unit: row.unit })}
      footer={<><Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={print} disabled={!card.data || rows.length === 0}>{t('card.print')}</Button><Button variant="outline" onClick={onClose}>{t('common.close')}</Button></>}>
      {card.data && (
        <p className="mb-3 flex flex-wrap gap-4 text-sm">
          <span>{t('card.entries')} : <strong className="tabular-nums">{f.number(card.data.entries)}</strong></span>
          <span>{t('card.exits')} : <strong className="tabular-nums">{f.number(card.data.exits)}</strong></span>
          <span>{t('card.balance')} : <strong className="tabular-nums">{f.number(card.data.balance)}</strong></span>
          {row.location && <span>{t('doc.location')} : <strong>{row.location}</strong></span>}
          {row.alarm !== undefined && <span>{t('doc.alarm')} : <strong className="tabular-nums">{f.number(row.alarm)}</strong></span>}
          {row.max !== undefined && <span>{t('doc.max')} : <strong className="tabular-nums">{f.number(row.max)}</strong></span>}
        </p>
      )}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('card.empty')}</p> : (
        <div className="max-h-[60vh] overflow-auto">
          <table className="w-full min-w-[60rem] text-sm">
            <caption className="sr-only">{t('card.title', { item: row.label })}</caption>
            <thead className="sticky top-0 bg-surface text-start text-xs text-muted-foreground">
              <tr><th className="whitespace-nowrap p-2 text-start">{t('card.date')}</th><th className="whitespace-nowrap p-2 text-start">{t('card.kind')}</th><th className="whitespace-nowrap p-2 text-start">{t('field.lot')}</th><th className="whitespace-nowrap p-2 text-end">{t('card.initial')}</th><th className="whitespace-nowrap p-2 text-end">{t('card.in')}</th><th className="whitespace-nowrap p-2 text-end">{t('card.out')}</th><th className="whitespace-nowrap p-2 text-end">{t('card.after')}</th><th className="whitespace-nowrap p-2 text-end">{t('card.unitPrice')}</th><th className="whitespace-nowrap p-2 text-end">{t('stock.value')}</th><th className="whitespace-nowrap p-2 text-start">{t('card.by')}</th><th className="whitespace-nowrap p-2 text-start">{t('card.ref')}</th></tr>
            </thead>
            <tbody>
              {rows.map(({ movement: m, before, balance }) => {
                const price = unitPriceOf(m);
                return (
                  <tr key={m.id} className="border-t border-border">
                    <td className="p-2 whitespace-nowrap">{f.dateTime(m.at)}</td>
                    <td className="p-2"><StatusBadge tone={MOVE_TONE[m.kind]}>{t(`kind.${m.kind}`)}</StatusBadge></td>
                    <td className="whitespace-nowrap p-2">{m.lotNumber}</td>
                    <td className="whitespace-nowrap p-2 text-end tabular-nums text-muted-foreground">{f.number(before)}</td>
                    <td className="whitespace-nowrap p-2 text-end tabular-nums">{m.delta > 0 ? f.number(m.delta) : ''}</td>
                    <td className="whitespace-nowrap p-2 text-end tabular-nums">{m.delta < 0 ? f.number(-m.delta) : ''}</td>
                    <td className="whitespace-nowrap p-2 text-end font-medium tabular-nums">{f.number(balance)}</td>
                    <td className="whitespace-nowrap p-2 text-end tabular-nums">{price === undefined ? '—' : money(Math.round(price))}</td>
                    <td className="whitespace-nowrap p-2 text-end tabular-nums">{m.value === undefined ? '—' : money(Math.abs(m.value))}</td>
                    <td className="p-2 min-w-32">{m.by}</td>
                    <td className="min-w-64 p-2 text-xs text-muted-foreground">{[m.supplierName, m.ref, m.reason].filter(Boolean).join(' · ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}

/** Stock d'alarme, stock maximum et emplacement d'un article dans le magasin : ils figurent sur la fiche de stock imprimée. */
export function SettingDialog({ storeId, row, onClose }: { storeId: string; row: StockRow; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [alarm, setAlarm] = useState(row.alarm === undefined ? '' : String(row.alarm));
  const [max, setMax] = useState(row.max === undefined ? '' : String(row.max));
  const [location, setLocation] = useState(row.location ?? '');
  const save = useStoreMutation(stores.saveSetting, { successTitle: t('done.setting'), onDone: onClose });
  const a = alarm.trim() === '' ? undefined : parseNumberText(alarm);
  const m = max.trim() === '' ? undefined : parseNumberText(max);
  const bad = (a !== undefined && !(a >= 0)) || (m !== undefined && !(m >= 0)) || (a !== undefined && m !== undefined && m < a);
  return (
    <ActionDialog open onClose={onClose} title={t('setting.title', { item: row.label })} description={t('setting.body', { unit: row.unit })} submitLabel={t('setting.submit')} pending={save.isPending} canSubmit={!bad}
      onSubmit={() => save.mutate({ storeId, itemId: row.itemId, alarm: a, max: m, location })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('setting.alarm')} hint={t('setting.alarmHint')}>{(c) => <NumberInput {...c} decimal value={alarm} onValueChange={setAlarm} />}</FormField>
        <FormField label={t('setting.max')} {...(a !== undefined && m !== undefined && m < a ? { error: t('setting.maxBelow') } : {})}>{(c) => <NumberInput {...c} decimal value={max} onValueChange={setMax} />}</FormField>
      </div>
      <FormField label={t('setting.location')} hint={t('setting.locationHint')}>{(c) => <Input {...c} maxLength={80} value={location} onChange={(e) => setLocation(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}
