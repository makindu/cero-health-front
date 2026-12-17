import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input, Select, Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { act } from './act';
import type { ActOrderView } from './act-service';
import { useActCatalog, useActMutation } from './use-act';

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
                <Select {...c} value={r.itemId} onChange={(e) => set(r.key, { itemId: e.target.value })}>
                  <option value="">{t('act.pick')}</option>
                  {(catalog.data ?? []).map((i) => <option key={i.id} value={i.id} disabled={rows.some((o) => o.key !== r.key && o.itemId === i.id)}>{i.label}</option>)}
                </Select>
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
