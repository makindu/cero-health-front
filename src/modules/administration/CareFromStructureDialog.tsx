import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/forms/controls';
import { SearchInput } from '@/components/forms/search-input';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { ActionDialog } from '../finance/ActionDialog';
import { treeRows } from '../structure/org-rules';
import { useAllCareServices, useCareLinks } from '../structure/use-care-links';
import { useOrgMutation, useOrgSnapshot } from '../structure/use-structure';
import { createServicesFromStructure, proposeFromStructure, type StructureCandidate } from './care-from-structure';
import { careUnitTypeOptions, useCareUnitTypes } from './care-unit-types';
import { CARE_UNIT_TYPES } from './data';

/** Unités de la structure qui n'ont pas encore de service de soins (liste proposée dans la fenêtre et comptée dans le bandeau). */
export function useStructureCandidates(): { candidates: StructureCandidate[]; pending: boolean; failed: boolean; unitCount: number } {
  const services = useAllCareServices();
  const links = useCareLinks();
  const org = useOrgSnapshot();
  const candidates = useMemo(() => {
    if (!org.data || !services.data || !links.data) return [];
    const rows = treeRows(org.data.units).map((r) => ({ id: r.unit.id, name: r.unit.name, code: r.unit.code, active: r.unit.active, path: r.path }));
    return proposeFromStructure(rows, services.data.map((s) => ({ id: s.id, name: s.name ?? '', code: s.code ?? '' })), links.data);
  }, [org.data, services.data, links.data]);
  return { candidates, pending: org.isPending || services.isPending || links.isPending, failed: org.isError || services.isError || links.isError, unitCount: org.data?.units.length ?? 0 };
}

/** Création guidée : l'administrateur coche les unités de la structure qui deviennent des services de soins (tout cocher / tout décocher). */
const fold = (v: string): string => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function CareFromStructureDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('administration');
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  const customTypes = useCareUnitTypes();
  const services = useAllCareServices().data ?? [];
  const { candidates, pending, failed, unitCount } = useStructureCandidates();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  // Type de service choisi pour chaque unité (« other » par défaut) ; la liste du haut l'applique d'un coup à toutes.
  const [types, setTypes] = useState<Readonly<Record<string, string>>>({});
  const typeOf = (id: string): string => types[id] ?? 'other';
  const [query, setQuery] = useState('');
  const picked = candidates.filter((c) => checked.has(c.unitId));
  // La recherche filtre la liste affichée ; « Tout cocher », « Tout décocher » et « Même type pour tous » ne touchent que les unités affichées.
  const visible = useMemo(() => { const q = fold(query.trim()); return q === '' ? candidates : candidates.filter((c) => fold(c.path.join(' ')).includes(q)); }, [candidates, query]);
  const toggle = (id: string): void => setChecked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const existing = useMemo(() => services.map((s) => ({ id: s.id, name: s.name ?? '', code: s.code ?? '' })), [services]);
  const run = useOrgMutation(async () => {
    try {
      return await createServicesFromStructure(picked, types, existing);
    } finally {
      // La liste des services (onglet) et celle des rattachements se relisent, même après un échec partiel.
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'services') });
    }
  }, { successTitle: t('careLinks.fromStructure.done'), onDone: onClose });
  const typeOptions = careUnitTypeOptions(CARE_UNIT_TYPES, (k) => t(`services.types.${k}`), customTypes.data ?? []);
  return (
    <ActionDialog open onClose={onClose} wide title={t('careLinks.fromStructure.title')} description={t('careLinks.fromStructure.hint')} submitLabel={t('careLinks.fromStructure.submit')}
      pending={run.isPending} canSubmit={picked.length > 0} dirty={checked.size > 0} onSubmit={() => run.mutate(undefined)}>
      {candidates.length === 0 ? (
        <p role={failed ? 'alert' : undefined} className={failed ? 'text-sm font-medium text-danger-ink' : 'text-sm text-muted-foreground'}>
          {pending ? t('careLinks.fromStructure.loading') : failed ? t('careLinks.fromStructure.loadFailed') : unitCount === 0 ? t('careLinks.fromStructure.noStructure') : t('careLinks.fromStructure.empty')}
        </p>
      ) : (
        <>
          <div className="mb-3">
            <SearchInput value={query} onChange={setQuery} debounceMs={150} label={t('careLinks.fromStructure.search')} placeholder={t('careLinks.fromStructure.search')} />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setChecked((prev) => new Set([...prev, ...visible.map((c) => c.unitId)]))}>{t('careLinks.fromStructure.selectAll')}</Button>
            <Button size="sm" variant="outline" onClick={() => setChecked((prev) => { const hidden = new Set(visible.map((c) => c.unitId)); return new Set([...prev].filter((id) => !hidden.has(id))); })}>{t('careLinks.fromStructure.selectNone')}</Button>
            <span className="text-sm text-muted-foreground" aria-live="polite">{t('careLinks.fromStructure.selected', { count: picked.length, total: candidates.length })}</span>
          </div>
          <label className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium">
            {t('careLinks.fromStructure.type')}
            <span className="w-56">
              <Select value="" onChange={(e) => { const v = e.target.value; if (v) setTypes((prev) => ({ ...prev, ...Object.fromEntries(visible.map((c) => [c.unitId, v])) })); }}>
                <option value="">{t('careLinks.fromStructure.typeChoose')}</option>
                {typeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </span>
          </label>
          <ul className="divide-y divide-border rounded-md border border-border">
            {visible.map((c) => (
              <li key={c.unitId} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-surface">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1" checked={checked.has(c.unitId)} onChange={() => toggle(c.unitId)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.path.join(' › ')}</span>
                    {c.action === 'link' && <span className="block text-xs text-muted-foreground">{t('careLinks.fromStructure.willLink', { name: c.careUnitName })}</span>}
                  </span>
                </label>
                {c.action === 'create' && (
                  <span className="w-44 shrink-0">
                    <Select aria-label={t('services.type')} value={typeOf(c.unitId)} onChange={(e) => setTypes((prev) => ({ ...prev, [c.unitId]: e.target.value }))}>
                      {typeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </Select>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {visible.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{t('careLinks.fromStructure.noMatch')}</p>}
        </>
      )}
    </ActionDialog>
  );
}
