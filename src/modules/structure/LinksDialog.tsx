import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Autocomplete } from '@/components/forms/autocomplete';
import { Input, Select } from '@/components/forms/controls';
import { ActionDialog } from '../finance/ActionDialog';
import { allFamilies, diffLinks, linkId, unlinkedFamilies, validateGroups, type LinkChange, type LinkKind, type OrgGroup, type OrgLink } from './org-links';
import { treeRows, type OrgUnit } from './org-rules';
import { orgLinks } from './org-links-store';
import type { CatalogEntry } from './org-revenue-service';
import { useCatalogEntries, useOrgGroups, useOrgLinks, useOrgMutation } from './use-structure';

/** Familles de base de HEALTH (catégories de facturation), dans l'ordre d'affichage ; toute autre catégorie du catalogue est ajoutée à la suite. */
export const FAMILIES = ['consultation', 'laboratory', 'pharmacy', 'hospitalization', 'room', 'procedure', 'nursing', 'consumable'] as const;

const parseId = (id: string): { kind: LinkKind; key: string } => {
  const at = id.indexOf(':');
  return { kind: id.slice(0, at) as LinkKind, key: id.slice(at + 1) };
};
const newGroupId = (): string => `grp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Rattachement des prestations de HEALTH aux unités de la structure. Ordre de priorité : exception par prestation, puis groupe de
 * prestations (libre, propre à l'établissement), puis famille. Ces choix n'appartiennent qu'à HEALTH ; l'arbre est commun à l'entreprise.
 * Une unité désactivée garde ses rattachements.
 */
export function LinksDialog({ units, onClose }: { units: readonly OrgUnit[]; onClose: () => void }) {
  const { t } = useTranslation('administration');
  const savedLinks = useOrgLinks();
  const savedGroups = useOrgGroups();
  const catalog = useCatalogEntries(true);
  const initial = useMemo(() => savedLinks.data ?? [], [savedLinks.data]);
  const initialGroups = useMemo(() => savedGroups.data ?? [], [savedGroups.data]);
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  const [groupsDraft, setGroupsDraft] = useState<OrgGroup[] | null>(null);
  const groups = groupsDraft ?? initialGroups;
  const activeGroups = groups.filter((g) => g.active);
  const rows = useMemo(() => treeRows(units), [units]);
  const byId = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const [pickItem, setPickItem] = useState('');
  const [pickUnit, setPickUnit] = useState('');
  const [groupPick, setGroupPick] = useState<Record<string, string>>({});

  const savedUnit = (id: string): string | null => initial.find((l) => l.id === id)?.unitId ?? null;
  const unitOf = (id: string): string => (id in draft ? draft[id] ?? '' : savedUnit(id) ?? '');
  const setUnit = (id: string, unitId: string): void => setDraft((d) => ({ ...d, [id]: unitId || null }));
  const editGroups = (fn: (all: OrgGroup[]) => OrgGroup[]): void => setGroupsDraft((prev) => fn([...(prev ?? initialGroups)]));

  const families = useMemo(() => allFamilies(FAMILIES, (catalog.data ?? []).map((c) => c.category)), [catalog.data]);
  const familyLabel = (f: string): string => t(`structure.links.family.${f}`, { defaultValue: f });
  const catalogByCode = useMemo(() => new Map((catalog.data ?? []).map((c) => [c.code, c])), [catalog.data]);
  const itemLabel = (code: string): string => catalogByCode.get(code)?.label ?? code;
  const exceptionKeys = useMemo(() => {
    const keys = new Set(initial.filter((l) => l.kind === 'item').map((l) => l.key));
    for (const id of Object.keys(draft)) if (id.startsWith('item:')) keys.add(id.slice(5));
    return [...keys].filter((k) => unitOf(linkId('item', k)) !== '').sort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, draft]);

  const changes: LinkChange[] = useMemo(() => {
    const all: LinkChange[] = initial.map((l) => ({ kind: l.kind, key: l.key, unitId: l.id in draft ? draft[l.id] ?? null : l.unitId }));
    for (const [id, unitId] of Object.entries(draft)) if (!initial.some((l) => l.id === id)) all.push({ ...parseId(id), unitId });
    return diffLinks(initial, all);
  }, [initial, draft]);
  const groupsDirty = groupsDraft !== null && JSON.stringify(groupsDraft) !== JSON.stringify(initialGroups);
  const problem = validateGroups(groups);
  const save = useOrgMutation(() => orgLinks.save(changes, groupsDraft ?? undefined), { successTitle: t('structure.links.saved'), onDone: onClose });

  const unitOptions = (current: string) => (
    <>
      {rows.filter((r) => r.unit.active || r.unit.id === current).map((r) => <option key={r.unit.id} value={r.unit.id}>{`${'\u2003'.repeat(r.depth)}${r.unit.name}${r.unit.active ? '' : ` (${t('structure.inactive')})`}`}</option>)}
      {current !== '' && !byId.has(current) && <option value={current}>{t('structure.links.unknownUnit')}</option>}
    </>
  );
  const missing = unlinkedFamilies(families.map((f) => ({ id: linkId('family', f), kind: 'family' as const, key: f, unitId: unitOf(linkId('family', f)) || null })) as OrgLink[], families);
  const taken = new Set(activeGroups.flatMap((g) => g.itemCodes));
  const addable = (catalog.data ?? []).filter((c) => c.active && !exceptionKeys.includes(c.code));
  const grouped = (catalog.data ?? []).filter((c) => c.active && !taken.has(c.code));
  const itemOption = (c: CatalogEntry) => (<span className="flex flex-col"><span>{c.label}</span><span className="text-xs text-muted-foreground">{c.code} · {familyLabel(c.category)}</span></span>);

  const addGroup = (): void => editGroups((all) => [...all, { id: newGroupId(), name: '', itemCodes: [], active: true }]);
  const removeGroup = (g: OrgGroup): void => {
    const isNew = !initialGroups.some((x) => x.id === g.id);
    editGroups((all) => (isNew ? all.filter((x) => x.id !== g.id) : all.map((x) => (x.id === g.id ? { ...x, active: false } : x))));
    setUnit(linkId('group', g.id), '');
  };
  const patchGroup = (id: string, patch: Partial<OrgGroup>): void => editGroups((all) => all.map((g) => (g.id === id ? { ...g, ...patch } : g)));

  return (
    <ActionDialog open wide onClose={onClose} title={t('structure.links.title')} description={t('structure.links.hint')} submitLabel={t('structure.links.save')}
      pending={save.isPending} canSubmit={(changes.length > 0 || groupsDirty) && problem === null} dirty={changes.length > 0 || groupsDirty} onSubmit={() => save.mutate(undefined)}>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t('structure.links.families')}</legend>
        {families.map((f) => {
          const current = unitOf(linkId('family', f));
          return (
            <div key={f} className="grid items-center gap-2 sm:grid-cols-[12rem_1fr]">
              <label htmlFor={`fam-${f}`} className="text-sm">{familyLabel(f)}</label>
              <Select id={`fam-${f}`} value={current} onChange={(e) => setUnit(linkId('family', f), e.target.value)}>
                <option value="">{t('structure.links.none')}</option>
                {unitOptions(current)}
              </Select>
            </div>
          );
        })}
        {missing.length > 0 && <p className="text-xs text-warning-ink">{t('structure.links.missing', { count: missing.length })}</p>}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t('structure.links.groups')}</legend>
        <p className="text-xs text-muted-foreground">{t('structure.links.groupsHint')}</p>
        {activeGroups.length === 0 && <p className="text-sm text-muted-foreground">{t('structure.links.noGroup')}</p>}
        <ul className="space-y-3">
          {activeGroups.map((g) => {
            const id = linkId('group', g.id);
            const current = unitOf(id);
            return (
              <li key={g.id} className="space-y-2 rounded-lg border border-border p-3">
                <div className="grid items-center gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Input aria-label={t('structure.links.groupName')} placeholder={t('structure.links.groupName')} value={g.name} maxLength={60} onChange={(e) => patchGroup(g.id, { name: e.target.value })} />
                  <Select aria-label={t('structure.links.pickUnit')} value={current} onChange={(e) => setUnit(id, e.target.value)}>
                    <option value="">{t('structure.links.none')}</option>
                    {unitOptions(current)}
                  </Select>
                  <Button size="sm" variant="outline" title={t('structure.links.removeGroup')} aria-label={`${t('structure.links.removeGroup')} — ${g.name}`} onClick={() => removeGroup(g)}><Trash2 className="size-4" aria-hidden /></Button>
                </div>
                {g.itemCodes.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {g.itemCodes.map((code) => (
                      <li key={code} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted py-0.5 ps-2.5 pe-1 text-xs">
                        <span className="max-w-48 truncate" title={itemLabel(code)}>{itemLabel(code)}</span>
                        <button type="button" className="inline-flex size-5 items-center justify-center rounded-full hover:bg-border" aria-label={`${t('structure.links.removeFromGroup')} — ${itemLabel(code)}`} onClick={() => patchGroup(g.id, { itemCodes: g.itemCodes.filter((c) => c !== code) })}><X className="size-3" aria-hidden /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <Autocomplete<CatalogEntry> aria-label={t('structure.links.addToGroup')} items={grouped} value={groupPick[g.id] ?? ''}
                  onChange={(key) => { if (key) { patchGroup(g.id, { itemCodes: [...g.itemCodes, key] }); setGroupPick((p) => ({ ...p, [g.id]: '' })); } }}
                  getKey={(c) => c.code} getLabel={(c) => c.label} getSearch={(c) => `${c.label} ${c.code} ${familyLabel(c.category)}`} renderOption={itemOption}
                  emptyText={t('structure.links.noItem')} placeholder={t('structure.links.addToGroup')} maxResults={8} />
              </li>
            );
          })}
        </ul>
        {problem && <p role="alert" className="text-sm text-danger-ink">{t(`structure.links.problem.${problem}`)}</p>}
        <Button size="sm" variant="outline" leftIcon={<Plus className="size-4" />} onClick={addGroup}>{t('structure.links.addGroup')}</Button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t('structure.links.exceptions')}</legend>
        <p className="text-xs text-muted-foreground">{t('structure.links.exceptionsHint')}</p>
        {exceptionKeys.length === 0 && <p className="text-sm text-muted-foreground">{t('structure.links.noException')}</p>}
        <ul className="space-y-2">
          {exceptionKeys.map((code) => {
            const current = unitOf(linkId('item', code));
            return (
              <li key={code} className="grid items-center gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <span className="min-w-0 truncate text-sm" title={itemLabel(code)}>{itemLabel(code)} <code className="text-xs text-muted-foreground">{code}</code></span>
                <Select aria-label={itemLabel(code)} value={current} onChange={(e) => setUnit(linkId('item', code), e.target.value)}>
                  {unitOptions(current)}
                </Select>
                <Button size="sm" variant="outline" title={t('structure.links.remove')} aria-label={`${t('structure.links.remove')} — ${itemLabel(code)}`} onClick={() => setUnit(linkId('item', code), '')}><Trash2 className="size-4" aria-hidden /></Button>
              </li>
            );
          })}
        </ul>
        <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Autocomplete<CatalogEntry> aria-label={t('structure.links.pickItem')} items={addable} value={pickItem} onChange={(key) => setPickItem(key)} getKey={(c) => c.code} getLabel={(c) => c.label}
            getSearch={(c) => `${c.label} ${c.code}`} renderOption={itemOption} emptyText={t('structure.links.noItem')} placeholder={t('structure.links.pickItem')} maxResults={8} />
          <Select aria-label={t('structure.links.pickUnit')} value={pickUnit} onChange={(e) => setPickUnit(e.target.value)}>
            <option value="">{t('structure.links.pickUnit')}</option>
            {unitOptions('')}
          </Select>
          <Button variant="outline" disabled={pickItem === '' || pickUnit === ''} onClick={() => { setUnit(linkId('item', pickItem), pickUnit); setPickItem(''); setPickUnit(''); }}>{t('structure.links.addException')}</Button>
        </div>
      </fieldset>
    </ActionDialog>
  );
}
