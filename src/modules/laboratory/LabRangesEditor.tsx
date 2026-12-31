import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/forms/form-field';
import { Input, Select } from '@/components/forms/controls';
import { Button } from '@/components/ui/button';
import { AGE_UNITS, emptyRange, rangeProblems, type AgeUnit, type LabRangeRow, type RangeSex } from './lab-ranges';

const MAX = 20;

/** Plages de référence conditionnelles d'un examen : sexe, âge, situation particulière. La plage de la fiche reste la plage par défaut. */
export function LabRangesEditor({ value, onChange }: { value: LabRangeRow[]; onChange: (rows: LabRangeRow[]) => void }) {
  const { t } = useTranslation('laboratory');
  const problems = rangeProblems(value);
  const set = (i: number, patch: Partial<LabRangeRow>): void => onChange(value.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold">{t('specs.ranges.title')}</p>
        <p className="text-xs text-muted-foreground">{t('specs.ranges.hint')}</p>
      </div>
      {value.map((r, i) => (
        <fieldset key={i} className="space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-xs text-muted-foreground">{t('specs.ranges.item', { n: i + 1 })}</legend>
          <div className="grid gap-2 sm:grid-cols-4">
            <FormField label={t('specs.ranges.sex')}>{(c) => (
              <Select {...c} value={r.sex} onChange={(e) => set(i, { sex: e.target.value as RangeSex })}>
                <option value="">{t('specs.ranges.sexAll')}</option>
                <option value="M">{t('specs.ranges.sexM')}</option>
                <option value="F">{t('specs.ranges.sexF')}</option>
              </Select>
            )}</FormField>
            <FormField label={t('specs.ranges.ageMin')}>{(c) => <Input {...c} inputMode="numeric" value={r.ageMin} onChange={(e) => set(i, { ageMin: e.target.value })} />}</FormField>
            <FormField label={t('specs.ranges.ageMax')}>{(c) => <Input {...c} inputMode="numeric" value={r.ageMax} onChange={(e) => set(i, { ageMax: e.target.value })} />}</FormField>
            <FormField label={t('specs.ranges.ageUnit')}>{(c) => (
              <Select {...c} value={r.ageUnit} onChange={(e) => set(i, { ageUnit: e.target.value as AgeUnit })}>
                {AGE_UNITS.map((u) => <option key={u} value={u}>{t(`specs.ranges.unit.${u}`)}</option>)}
              </Select>
            )}</FormField>
          </div>
          <FormField label={t('specs.ranges.context')} hint={t('specs.ranges.contextHint')}>{(c) => <Input {...c} maxLength={40} value={r.context} onChange={(e) => set(i, { context: e.target.value })} />}</FormField>
          <div className="grid gap-2 sm:grid-cols-3">
            <FormField label={t('specs.low')}>{(c) => <Input {...c} inputMode="decimal" value={r.low} onChange={(e) => set(i, { low: e.target.value })} />}</FormField>
            <FormField label={t('specs.high')}>{(c) => <Input {...c} inputMode="decimal" value={r.high} onChange={(e) => set(i, { high: e.target.value })} />}</FormField>
            <FormField label={t('specs.refText')}>{(c) => <Input {...c} maxLength={100} value={r.refText} onChange={(e) => set(i, { refText: e.target.value })} />}</FormField>
          </div>
          {problems[i] && <p className="text-xs text-danger-ink" role="alert">{t(`specs.ranges.problem.${problems[i]}`)}</p>}
          <div className="text-end">
            <Button size="sm" variant="outline" type="button" leftIcon={<Trash2 className="size-4" />} onClick={() => onChange(value.filter((_, k) => k !== i))}>{t('specs.ranges.remove')}</Button>
          </div>
        </fieldset>
      ))}
      {value.length < MAX && <Button size="sm" variant="outline" type="button" leftIcon={<Plus className="size-4" />} onClick={() => onChange([...value, emptyRange()])}>{t('specs.ranges.add')}</Button>}
    </div>
  );
}
