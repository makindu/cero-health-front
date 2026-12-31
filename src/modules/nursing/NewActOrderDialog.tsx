import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { Input, Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { act } from './act';
import type { ActOrderView } from './act-service';
import { useActCatalog, useActMutation } from './use-act';

interface ActChoice { id: string; code: string; label: string }
interface Row { key: number; itemId: string; quantity: string }

/** Le médecin prescrit des actes du catalogue (pansement, injection…) avec une quantité ; la facture est créée avec la prescription. */
export function NewActOrderDialog({ patientId, consultationId, onClose, onCreated }: { patientId: string; consultationId?: string; onClose: () => void; onCreated: (v: ActOrderView) => void }) {
  const { t } = useTranslation('nursing');
  const catalog = useActCatalog();
  const [rows, setRows] = useState<Row[]>([{ key: 1, itemId: '', quantity: '1' }]);
  const [note, setNote] = useState('');
  const create = useActMutation(act.order, { successTitle: t('act.created'), onDone: onCreated });
  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const ready = rows.every((r) => r.itemId !== '' && Number.isInteger(Number(r.quantity)) && Number(r.quantity) >= 1);
  return (
    <Dialog open onClose={onClose} title={t('act.dialogTitle')} description={t('act.dialogHint')}
      footer={<>
        <Button variant="outline" onClick={onClose}>{t('act.cancel')}</Button>
        <Button loading={create.isPending} disabled={!ready} onClick={() => create.mutate({ patientId, consultationId, note, lines: rows.map((r) => ({ catalogItemId: r.itemId, quantity: Number(r.quantity) })) })}>{t('act.submit')}</Button>
      </>}>
      <div className="space-y-4">
        {rows.map((r, index) => (
          <div key={r.key} className="grid items-end gap-3 sm:grid-cols-[1fr_7rem_auto]">
            <FormField label={t('act.item')} required>
              {(c) => (
                <Autocomplete<ActChoice> {...c} items={(catalog.data ?? []).filter((i) => i.id === r.itemId || !rows.some((o) => o.itemId === i.id))} value={r.itemId}
                  onChange={(key) => set(r.key, { itemId: key })} getKey={(i) => i.id} getLabel={(i) => i.label} getSearch={(i) => `${i.label} ${i.code}`}
                  renderOption={(i) => <span className="flex w-full items-baseline justify-between gap-3"><span>{i.label}</span>{i.code && <code className="text-xs text-muted-foreground">{i.code}</code>}</span>}
                  emptyText={t('act.noMatch')} placeholder={t('act.pick')} maxResults={10} />
              )}
            </FormField>
            <FormField label={t('act.quantity')} required>{(c) => <Input {...c} type="number" min={1} max={99} step={1} value={r.quantity} onChange={(e) => set(r.key, { quantity: e.target.value })} />}</FormField>
            <Button variant="ghost" size="sm" aria-label={t('act.remove')} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 className="size-4" /></Button>
            {index === rows.length - 1 && <span className="sr-only">{t('act.item')}</span>}
          </div>
        ))}
        {catalog.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('act.noCatalog')}</p>}
        <Button variant="outline" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setRows((rs) => [...rs, { key: Math.max(...rs.map((x) => x.key)) + 1, itemId: '', quantity: '1' }])}>{t('act.addLine')}</Button>
        <FormField label={t('act.note')}>{(c) => <Textarea {...c} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
        <p className="text-xs text-muted-foreground">{t('act.invoiceNotice')}</p>
      </div>
    </Dialog>
  );
}
