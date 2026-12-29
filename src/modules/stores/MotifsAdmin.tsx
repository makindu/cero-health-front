import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { NumberInput } from '@/components/forms/number-input';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { decimalsOf } from '@/core/money/money';
import { ActionDialog } from '../finance/ActionDialog';
import { useMoney } from '../finance/use-finance';
import { STOCK_CURRENCY, costToMinor } from './cost-input';
import { CEILING_PERIODS, MOTIF_KINDS, type CeilingPeriod, type ConsumptionMotif, type MotifKind } from './store-rules';
import { storesSource as stores } from './stores-source';
import { useMotifs, useStoreMutation } from './use-stores';

/** Motifs de consommation interne de l'établissement et plafonds par agent : réglage réservé à l'administrateur. */
export function MotifsAdmin({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('stores');
  const money = useMoney();
  const list = useMotifs();
  const [editing, setEditing] = useState<ConsumptionMotif | 'new' | null>(null);
  const toggle = useStoreMutation((m: ConsumptionMotif) => stores.setMotifActive(m.id, !m.active), { successTitle: t('done.motifActive') });
  return (
    <Dialog open onClose={onClose} wide title={t('motifs.title')} description={t('motifs.body')} footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      <div className="mb-3 flex justify-end"><Button leftIcon={<Plus className="size-4" />} onClick={() => setEditing('new')}>{t('motifs.new')}</Button></div>
      <div className="overflow-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('motifs.title')}</caption>
          <thead className="text-muted-foreground"><tr><th className="p-2 text-start">{t('suppliers.name')}</th><th className="p-2 text-start">{t('motifs.kind')}</th><th className="p-2 text-start">{t('motifs.ceiling')}</th><th className="p-2 text-start">{t('transfer.statusLabel')}</th><th /></tr></thead>
          <tbody>
            {(list.data ?? []).map((m) => (
              <tr key={m.id} className="border-t border-border">
                <td className="p-2 font-medium">{m.name}</td>
                <td className="p-2">{t(`motifs.kinds.${m.kind}`)}</td>
                <td className="p-2">{m.ceiling ? `${money(m.ceiling.amount)} / ${t(`consume.period.${m.ceiling.period}`)}` : '—'}</td>
                <td className="p-2"><StatusBadge tone={m.active ? 'success' : 'neutral'}>{m.active ? t('admin.active') : t('admin.inactive')}</StatusBadge></td>
                <td className="p-2 text-end"><span className="inline-flex gap-1"><Button size="sm" variant="outline" leftIcon={<Pencil className="size-4" />} onClick={() => setEditing(m)}>{t('common.edit')}</Button><Button size="sm" variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate(m)}>{m.active ? t('admin.deactivate') : t('admin.activate')}</Button></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <MotifForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}

function MotifForm({ initial, onClose }: { initial: ConsumptionMotif | null; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<MotifKind>(initial?.kind ?? 'other');
  const [amount, setAmount] = useState(initial?.ceiling ? String(initial.ceiling.amount / 10 ** decimalsOf(STOCK_CURRENCY)) : '');
  const [period, setPeriod] = useState<CeilingPeriod>(initial?.ceiling?.period ?? 'month');
  const save = useStoreMutation(stores.saveMotif, { successTitle: t('done.motifSave'), onDone: onClose });
  const ceiling = kind === 'staff' ? costToMinor(amount) : undefined;
  const bad = kind === 'staff' && amount.trim() !== '' && !(ceiling !== undefined && ceiling > 0);
  return (
    <ActionDialog open onClose={onClose} title={initial ? t('motifs.editTitle') : t('motifs.new')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={name.trim() !== '' && !bad}
      onSubmit={() => save.mutate({ ...(initial ? { id: initial.id } : {}), name, kind, ceilingAmount: ceiling, ceilingPeriod: period })}>
      <FormField label={t('suppliers.name')} required>{(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} />}</FormField>
      <FormField label={t('motifs.kind')} hint={t(`motifs.kindHint.${kind}`)}>
        {(c) => <Select {...c} value={kind} onChange={(e) => setKind(e.target.value as MotifKind)}>{MOTIF_KINDS.map((k) => <option key={k} value={k}>{t(`motifs.kinds.${k}`)}</option>)}</Select>}
      </FormField>
      {kind === 'staff' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t('motifs.ceilingAmount')} hint={t('motifs.ceilingHint')}>{(c) => <NumberInput {...c} decimal value={amount} onValueChange={setAmount} />}</FormField>
          <FormField label={t('motifs.ceilingPeriod')}>
            {(c) => <Select {...c} value={period} onChange={(e) => setPeriod(e.target.value as CeilingPeriod)}>{CEILING_PERIODS.map((p) => <option key={p} value={p}>{t(`consume.period.${p}`)}</option>)}</Select>}
          </FormField>
        </div>
      )}
    </ActionDialog>
  );
}
