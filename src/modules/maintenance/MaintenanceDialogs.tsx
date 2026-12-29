import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField, Input, Select, Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { civilDay } from '../structure/periods';
import { ActionDialog } from '../finance/ActionDialog';
import { useStoreMutation } from '../stores/use-stores';
import { maintenanceSource as maintenance } from './maintenance-source';
import { BUILTIN_KINDS, TYPE_NAME_MAX, validateMaintenance, type MaintenanceRecord } from './maintenance-rules';
import { useMaintenanceTypes } from './use-maintenance';

/** Enregistrer ou corriger une intervention : date, service, lieu, équipement, type, intervention, technicien. */
export function MaintenanceDialog({ record, units, onClose }: { record?: MaintenanceRecord; units: { id: string; name: string }[]; onClose: () => void }) {
  const { t } = useTranslation('maintenance');
  const today = civilDay(new Date());
  const [day, setDay] = useState(record?.day ?? today);
  const [unitId, setUnitId] = useState(record?.unitId ?? '');
  const [place, setPlace] = useState(record?.place ?? '');
  const [equipment, setEquipment] = useState(record?.equipment ?? '');
  const types = useMaintenanceTypes();
  const [kind, setKind] = useState<string>(record?.kind ?? 'corrective');
  const [adding, setAdding] = useState(false);
  const [newType, setNewType] = useState('');
  const [intervention, setIntervention] = useState(record?.intervention ?? '');
  const [technician, setTechnician] = useState(record?.technician ?? '');
  const [external, setExternal] = useState(record?.external ?? false);
  const save = useStoreMutation(maintenance.save, { successTitle: record ? t('done.update') : t('done.create'), onDone: onClose });
  const addType = useStoreMutation(maintenance.addType, { successTitle: t('done.type'), onDone: (created) => { setKind(created.id); setNewType(''); setAdding(false); } });
  const kinds = types.data ?? [];
  const known = kinds.some((x) => x.id === kind) || record?.kind === kind;
  const draft = { day, unitId, place, equipment, kind, intervention, technician };
  const ok = known && validateMaintenance(draft, today, [kind]) === null;
  const typeName = (x: { id: string; name: string }): string => (BUILTIN_KINDS.includes(x.id) ? t(`kind.${x.id}`) : x.name);
  const submitType = (): void => { if (newType.trim() !== '' && !addType.isPending) addType.mutate(newType); };
  return (
    <ActionDialog open onClose={onClose} title={record ? t('form.editTitle', { number: record.number }) : t('form.createTitle')} description={t('form.body')} submitLabel={record ? t('form.update') : t('form.create')}
      pending={save.isPending} canSubmit={ok} wide="full" onSubmit={() => save.mutate({ ...draft, external, ...(record ? { id: record.id } : {}) })}>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <FormField label={t('field.day')} required>{(c) => <DateField {...c} value={day} max={today} onChange={(e) => setDay(e.target.value)} />}</FormField>
        <FormField label={t('field.service')} required>{(c) => <Select {...c} value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">{t('field.choose')}</option>{units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</FormField>
        <FormField label={t('field.place')} hint={t('field.placeHint')}>{(c) => <Input {...c} maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} />}</FormField>
        <FormField label={t('field.equipment')} required hint={t('field.equipmentHint')}>{(c) => <Input {...c} maxLength={120} value={equipment} onChange={(e) => setEquipment(e.target.value)} />}</FormField>
        <div>
          <FormField label={t('field.kind')} required>{(c) => <Select {...c} value={kind} onChange={(e) => setKind(e.target.value)}>
            {record && !kinds.some((x) => x.id === record.kind) && <option value={record.kind}>{BUILTIN_KINDS.includes(record.kind) ? t(`kind.${record.kind}`) : record.kindName}</option>}
            {kinds.map((x) => <option key={x.id} value={x.id}>{typeName(x)}</option>)}</Select>}</FormField>
          {adding ? (
            <div className="mt-2 flex items-start gap-2">
              <Input aria-label={t('field.newType')} placeholder={t('field.newType')} autoFocus maxLength={TYPE_NAME_MAX} value={newType} onChange={(e) => setNewType(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submitType(); } }} />
              <Button type="button" size="sm" disabled={newType.trim() === '' || addType.isPending} onClick={submitType}>{t('field.addType')}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setAdding(false); setNewType(''); }}>{t('field.cancelType')}</Button>
            </div>
          ) : <Button type="button" size="sm" variant="ghost" className="mt-1" leftIcon={<Plus className="size-4" />} onClick={() => setAdding(true)}>{t('field.addTypeOpen')}</Button>}
        </div>
        <FormField label={t('field.technician')} required>{(c) => <Input {...c} maxLength={120} value={technician} onChange={(e) => setTechnician(e.target.value)} />}</FormField>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={external} onChange={(e) => setExternal(e.target.checked)} />{t('field.external')}</label>
      <div className="mt-3"><FormField label={t('field.intervention')} required>{(c) => <Textarea {...c} rows={4} maxLength={2000} value={intervention} onChange={(e) => setIntervention(e.target.value)} />}</FormField></div>
    </ActionDialog>
  );
}

/** Annuler une intervention saisie par erreur : elle reste en historique avec son motif, et n'est plus comptée. */
export function CancelMaintenanceDialog({ record, onClose }: { record: MaintenanceRecord; onClose: () => void }) {
  const { t } = useTranslation('maintenance');
  const [reason, setReason] = useState('');
  const save = useStoreMutation(maintenance.cancel, { successTitle: t('done.cancel'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('cancel.title', { number: record.number })} description={t('cancel.body')} submitLabel={t('cancel.submit')} tone="danger" pending={save.isPending} canSubmit={reason.trim() !== ''}
      onSubmit={() => save.mutate({ id: record.id, reason })}>
      <FormField label={t('cancel.reason')} required>{(c) => <Textarea {...c} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}
