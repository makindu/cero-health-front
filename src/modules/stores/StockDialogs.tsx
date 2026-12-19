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
import { ISSUE_REASONS, type MoveKind, type StoreLot } from './store-rules';
import { stores, type ItemChoice } from './store-service';
import { useCard, useStoreMutation } from './use-stores';

export const todayIso = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const MOVE_TONE: Record<MoveKind, 'success' | 'danger' | 'warning' | 'info' | 'neutral'> = { receive: 'success', issue: 'danger', adjust: 'warning', transferOut: 'info', transferIn: 'info', inventory: 'warning' };

/** Entrée de stock dans un magasin : article, lot, quantité (unité de base), péremption, référence (bon de livraison). */
export function ReceiveDialog({ storeId, items, onClose }: { storeId: string; items: ItemChoice[]; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [itemId, setItemId] = useState('');
  const [lot, setLot] = useState('');
  const [qty, setQty] = useState('');
  const [expiry, setExpiry] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const item = items.find((i) => i.id === itemId);
  const save = useStoreMutation(stores.receive, { successTitle: t('done.receive'), onDone: onClose });
  const quantity = parseNumberText(qty);
  return (
    <ActionDialog open onClose={onClose} title={t('receive.title')} description={t('receive.body')} submitLabel={t('receive.submit')} pending={save.isPending}
      canSubmit={itemId !== '' && lot.trim() !== '' && quantity > 0}
      onSubmit={() => save.mutate({ storeId, itemId, lotNumber: lot, quantity, expiresAt: expiry || null, reference, note })}>
      <FormField label={t('field.item')} required>
        {(c) => <Autocomplete<ItemChoice> {...c} items={items} value={itemId} onChange={setItemId} getKey={(i) => i.id} getLabel={(i) => i.label} getSearch={(i) => `${i.label} ${i.code}`} emptyText={t('item.noMatch')} placeholder={t('item.search')} />}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label={t('field.lot')} required>{(c) => <Input {...c} value={lot} onChange={(e) => setLot(e.target.value)} />}</FormField>
        <FormField label={item?.unit ? t('field.quantityIn', { unit: item.unit }) : t('field.quantity')} required>{(c) => <NumberInput {...c} decimal value={qty} onValueChange={setQty} />}</FormField>
        <FormField label={t('field.expiry')}>{(c) => <DateField {...c} value={expiry} onChange={(e) => setExpiry(e.target.value)} />}</FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('field.reference')} hint={t('field.referenceHint')}>{(c) => <Input {...c} value={reference} onChange={(e) => setReference(e.target.value)} />}</FormField>
        <FormField label={t('field.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
      </div>
    </ActionDialog>
  );
}

/** Sortie manuelle d'un lot (casse, péremption, perte, consommation interne…) : motif obligatoire. */
export function IssueDialog({ storeId, lot, label, unit, onClose }: { storeId: string; lot: StoreLot; label: string; unit: string; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const save = useStoreMutation(stores.issue, { successTitle: t('done.issue'), onDone: onClose });
  const quantity = parseNumberText(qty);
  return (
    <ActionDialog open onClose={onClose} title={t('issue.title', { item: label })} description={t('issue.body', { lot: lot.lotNumber, qty: lot.quantity, unit })} submitLabel={t('issue.submit')} tone="danger" pending={save.isPending}
      canSubmit={quantity > 0 && quantity <= lot.quantity && reason !== '' && (reason !== 'other' || detail.trim() !== '')}
      onSubmit={() => save.mutate({ storeId, lotId: lot.id, quantity, reason, detail })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('field.quantity')} required>{(c) => <NumberInput {...c} decimal value={qty} onValueChange={setQty} />}</FormField>
        <FormField label={t('field.reason')} required>
          {(c) => (
            <Select {...c} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">{t('field.choose')}</option>
              {ISSUE_REASONS.map((r) => <option key={r} value={r}>{t(`issue.reason.${r}`)}</option>)}
            </Select>
          )}
        </FormField>
      </div>
      {reason !== '' && <FormField label={t('field.detail')} required={reason === 'other'}>{(c) => <Input {...c} value={detail} onChange={(e) => setDetail(e.target.value)} />}</FormField>}
    </ActionDialog>
  );
}

/** Fiche de stock : tous les mouvements d'un article dans le magasin, avec le solde après chaque ligne. */
export function CardDialog({ storeId, itemId, label, unit, onClose }: { storeId: string; itemId: string; label: string; unit: string; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const card = useCard(storeId, itemId);
  const rows = card.data?.rows ?? [];
  return (
    <Dialog open onClose={onClose} wide title={t('card.title', { item: label })} description={t('card.body', { unit })} footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      {card.data && (
        <p className="mb-3 flex flex-wrap gap-4 text-sm">
          <span>{t('card.entries')} : <strong className="tabular-nums">{f.number(card.data.entries)}</strong></span>
          <span>{t('card.exits')} : <strong className="tabular-nums">{f.number(card.data.exits)}</strong></span>
          <span>{t('card.balance')} : <strong className="tabular-nums">{f.number(card.data.balance)}</strong></span>
        </p>
      )}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('card.empty')}</p> : (
        <div className="max-h-[60vh] overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('card.title', { item: label })}</caption>
            <thead className="sticky top-0 bg-surface text-start text-xs text-muted-foreground">
              <tr><th className="p-2 text-start">{t('card.date')}</th><th className="p-2 text-start">{t('card.kind')}</th><th className="p-2 text-start">{t('field.lot')}</th><th className="p-2 text-end">{t('card.initial')}</th><th className="p-2 text-end">{t('card.in')}</th><th className="p-2 text-end">{t('card.out')}</th><th className="p-2 text-end">{t('card.after')}</th><th className="p-2 text-start">{t('card.by')}</th><th className="p-2 text-start">{t('card.ref')}</th></tr>
            </thead>
            <tbody>
              {rows.map(({ movement: m, before, balance }) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="p-2 whitespace-nowrap">{f.dateTime(m.at)}</td>
                  <td className="p-2"><StatusBadge tone={MOVE_TONE[m.kind]}>{t(`kind.${m.kind}`)}</StatusBadge></td>
                  <td className="p-2">{m.lotNumber}</td>
                  <td className="p-2 text-end tabular-nums text-muted-foreground">{f.number(before)}</td>
                  <td className="p-2 text-end tabular-nums">{m.delta > 0 ? f.number(m.delta) : ''}</td>
                  <td className="p-2 text-end tabular-nums">{m.delta < 0 ? f.number(-m.delta) : ''}</td>
                  <td className="p-2 text-end font-medium tabular-nums">{f.number(balance)}</td>
                  <td className="p-2">{m.by}</td>
                  <td className="p-2 text-xs text-muted-foreground">{[m.ref, m.reason].filter(Boolean).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
