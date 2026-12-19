import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/forms/form-field';
import { Autocomplete } from '@/components/forms/autocomplete';
import { Input, Select } from '@/components/forms/controls';
import { ActionDialog } from '../finance/ActionDialog';
import { MAX_DEPTH, descendantIds, suggestCode, treeRows, validateUnit, type HeadCandidate, type OrgUnit } from './org-rules';
import { orgSource } from './org-service';
import { useHeadCandidates, useOrgMutation } from './use-structure';

const foldName = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Création ou modification d'une unité (nom, code, rattachement, responsable). Déplacer = changer le rattachement. */
export function UnitFormDialog({ units, unit, parentId, levelOf, onClose }: {
  units: readonly OrgUnit[];
  unit?: OrgUnit;
  parentId?: string | null;
  levelOf: (depth: number) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation('administration');
  const [name, setName] = useState(unit?.name ?? '');
  const [code, setCode] = useState(unit?.code ?? '');
  const [codeTouched, setCodeTouched] = useState(Boolean(unit));
  const [parent, setParent] = useState<string>(unit ? unit.parentId ?? '' : parentId ?? '');
  const candidates = useHeadCandidates();
  const staff = candidates.data ?? [];
  const [headId, setHeadId] = useState(unit?.headId ?? '');
  // Ancien responsable saisi à la main (avant le rattachement au personnel) : on le retrouve par son nom, sinon il est signalé.
  const legacy = unit && unit.head && !unit.headId ? unit.head : '';
  const [legacyHandled, setLegacyHandled] = useState(false);
  useEffect(() => {
    if (!legacy || legacyHandled || !candidates.isSuccess) return;
    const found = staff.filter((m) => foldName(m.name) === foldName(legacy));
    if (found.length === 1) setHeadId(found[0]!.id);
    setLegacyHandled(true);
  }, [legacy, legacyHandled, candidates.isSuccess, staff]);
  const own = unit ? descendantIds(units, unit.id) : new Set<string>();
  const options = treeRows(units).filter((r) => r.unit.id !== unit?.id && !own.has(r.unit.id) && (r.unit.active || r.unit.id === unit?.parentId));
  const effectiveCode = codeTouched ? code : suggestCode(units, name, parent || null);
  const draft = { ...(unit ? { id: unit.id } : {}), code: effectiveCode, name, parentId: parent || null, ...(headId ? { headId } : {}) };
  const problem = validateUnit(units, draft);
  const run = useOrgMutation(
    () => (unit ? orgSource.updateUnit(unit.id, draft) : orgSource.createUnit(draft)),
    { successTitle: unit ? t('structure.done.updated') : t('structure.done.created'), onDone: onClose },
  );
  const level = parent ? levelOf((options.find((r) => r.unit.id === parent)?.depth ?? 0) + 1) : levelOf(0);
  return (
    <ActionDialog open onClose={onClose} title={unit ? t('structure.form.editTitle') : t('structure.form.createTitle')} description={t('structure.form.level', { level })}
      submitLabel={unit ? t('structure.form.save') : t('structure.form.create')} pending={run.isPending} canSubmit={problem === null} dirty={name !== (unit?.name ?? '') || headId !== (unit?.headId ?? '')}
      onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('structure.form.name')} required>{(c) => <Input {...c} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</FormField>
      <FormField label={t('structure.form.parent')}>
        {(c) => (
          <Select {...c} value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">{t('structure.form.root')}</option>
            {options.map((r) => <option key={r.unit.id} value={r.unit.id}>{r.path.join(' › ')}</option>)}
          </Select>
        )}
      </FormField>
      <FormField label={t('structure.form.code')} hint={t('structure.form.codeHint')} required>
        {(c) => <Input {...c} value={effectiveCode} maxLength={30} onChange={(e) => { setCodeTouched(true); setCode(e.target.value); }} />}
      </FormField>
      <FormField label={t('structure.form.head')} hint={t('structure.form.headHint')}>
        {(c) => (
          <Autocomplete<HeadCandidate> {...c} items={staff} value={headId} onChange={(key) => setHeadId(key)} getKey={(m) => m.id} getLabel={(m) => m.name}
            getSearch={(m) => `${m.name} ${m.role ? t(`roles.names.${m.role}`, { defaultValue: '' }) : ''}`}
            renderOption={(m) => (<span className="flex flex-col"><span>{m.name}</span>{m.role && <span className="text-xs text-muted-foreground">{t(`roles.names.${m.role}`, { defaultValue: '' })}</span>}</span>)}
            emptyText={t('structure.form.headNone')} placeholder={t('structure.form.headPlaceholder')} maxResults={8} />
        )}
      </FormField>
      {legacy && headId === '' && <p className="text-xs text-warning-ink">{t('structure.form.headLegacy', { name: legacy })}</p>}
      {problem && name.trim() !== '' && <p role="alert" className="text-sm text-danger-ink">{t(`structure.problem.${problem}`, { max: MAX_DEPTH })}</p>}
    </ActionDialog>
  );
}
