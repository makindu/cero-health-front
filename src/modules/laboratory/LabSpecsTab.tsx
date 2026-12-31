import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchInput } from '@/components/forms/search-input';
import { MultiPicker } from '@/components/forms/autocomplete';
import { Input } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { ActionDialog } from '../finance/ActionDialog';
import { isComposite, parseNumber, rangeLabel, type LabSpec } from './lab-specs';
import { referenceFromApi } from '../_shared/reference-data';
import { LabRangesEditor } from './LabRangesEditor';
import { rangeProblems, type LabRangeRow } from './lab-ranges';
import { labSpecs } from './lab-specs-store';
import { useLabCatalog, useLabMutation, useLabSpecs } from './use-lab';

interface Row { id: string; code: string; label: string; spec?: LabSpec }
const PER_PAGE = 15;
const matchesQuery = (q: string, ...fields: string[]): boolean => { const n = q.trim().toLowerCase(); return n === '' || fields.some((f) => f.toLowerCase().includes(n)); };

/** Fiches techniques : unité, valeurs de référence et composition de chaque examen, complétées par le laboratoire (mode local). */
export function LabSpecsTab() {
  const { t } = useTranslation('laboratory');
  const catalog = useLabCatalog();
  const specs = useLabSpecs();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | null>(null);
  const rows = useMemo<Row[]>(() => (catalog.data ?? []).map((c) => ({ ...c, spec: specs.data?.find((s) => s.itemId === c.id) })).filter((r) => matchesQuery(search, r.label, r.code)).sort((a, b) => a.label.localeCompare(b.label)), [catalog.data, specs.data, search]);
  const label = (id: string): string => catalog.data?.find((c) => c.id === id)?.label ?? id;
  const columns: Column<Row>[] = [
    { id: 'label', header: t('specs.exam'), primary: true, cell: (r) => <span className="font-medium">{r.label}<span className="ms-2 text-xs text-muted-foreground">{r.code}</span></span> },
    { id: 'kind', header: t('specs.kind'), cell: (r) => (isComposite(r.spec) ? <StatusBadge tone="info">{t('specs.composite', { count: r.spec!.components.length })}</StatusBadge> : t('specs.simple')) },
    { id: 'composition', header: t('specs.composition'), cell: (r) => (isComposite(r.spec) ? <span className="text-xs">{r.spec!.components.map(label).join(', ')}</span> : '—') },
    { id: 'unit', header: t('detail.unit'), cell: (r) => r.spec?.unit || '—' },
    { id: 'ref', header: t('detail.reference'), cell: (r) => (r.spec && !isComposite(r.spec) ? rangeLabel(r.spec) || '—' : '—') },
    { id: 'state', header: t('specs.state'), cell: (r) => { const done = isComposite(r.spec) || Boolean(r.spec && (r.spec.unit || r.spec.low !== null || r.spec.high !== null || r.spec.refText)); return <StatusBadge tone={done ? 'success' : 'warning'}>{done ? t('specs.complete') : t('specs.toComplete')}</StatusBadge>; } },
    { id: 'edit', header: '', className: 'text-end', cell: (r) => <Can permission={P.laboratory.resultsEnter}><Button size="sm" variant="outline" onClick={() => setEditing(r)}>{t('specs.fill')}</Button></Can> },
  ];
  return (
    <Card title={t('specs.title')}>
      <p className="mb-3 text-sm text-muted-foreground">{t('specs.hint')}</p>
      <div className="mb-3"><SearchInput label={t('specs.search')} value={search} onChange={(v) => { setSearch(v); setPage(1); }} /></div>
      <DataTable caption={t('specs.title')} columns={columns} rows={rows.slice((page - 1) * PER_PAGE, page * PER_PAGE)} getRowId={(r) => r.id} loading={catalog.isPending || specs.isPending} error={catalog.error ?? specs.error}
        emptyTitle={t('specs.empty')} pagination={{ page, perPage: PER_PAGE, total: rows.length, onPageChange: setPage }} />
      {editing && <SpecDialog row={editing} choices={(catalog.data ?? []).filter((c) => c.id !== editing.id)} specs={specs.data ?? []} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function SpecDialog({ row, choices, specs, onClose }: { row: Row; choices: { id: string; code: string; label: string }[]; specs: LabSpec[]; onClose: () => void }) {
  const { t } = useTranslation('laboratory');
  const spec = row.spec;
  const [unit, setUnit] = useState(spec?.unit ?? '');
  const [low, setLow] = useState(spec?.low !== null && spec?.low !== undefined ? String(spec.low).replace('.', ',') : '');
  const [high, setHigh] = useState(spec?.high !== null && spec?.high !== undefined ? String(spec.high).replace('.', ',') : '');
  const [refText, setRefText] = useState(spec?.refText ?? '');
  const [components, setComponents] = useState<string[]>(spec?.components ?? []);
  const [composite, setComposite] = useState(isComposite(spec));
  const apiMode = referenceFromApi();
  const [ranges, setRanges] = useState<LabRangeRow[]>(spec?.ranges ?? []);
  const save = useLabMutation(labSpecs.save, { successTitle: t('specs.saved'), onDone: onClose });
  // Un examen déjà composant d'un autre ne peut pas devenir composé ; un composé ne peut pas être composant.
  const usedAsPart = specs.some((s) => s.itemId !== row.id && s.components.includes(row.id));
  const pickable = choices.filter((c) => !isComposite(specs.find((s) => s.itemId === c.id)));
  const lo = low.trim() === '' ? null : parseNumber(low);
  const hi = high.trim() === '' ? null : parseNumber(high);
  const boundsBad = (low.trim() !== '' && lo === null) || (high.trim() !== '' && hi === null) || (lo !== null && hi !== null && lo > hi);
  const rangesOk = rangeProblems(ranges).every((p) => p === null);
  const ok = composite ? components.length > 0 : !boundsBad && rangesOk;
  return (
    <ActionDialog open onClose={onClose} title={t('specs.dialogTitle', { exam: row.label })} description={t('specs.dialogBody')} submitLabel={t('specs.save')} pending={save.isPending} canSubmit={ok}
      onSubmit={() => save.mutate(composite ? { itemId: row.id, unit: '', low: null, high: null, refText: '', components } : { itemId: row.id, unit, low: lo, high: hi, refText, components: [], ...(apiMode ? { ranges } : {}) })}>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={composite} disabled={usedAsPart} onChange={(e) => setComposite(e.target.checked)} />
        {t('specs.makeComposite')}
      </label>
      {usedAsPart && <p className="text-xs text-muted-foreground">{t('specs.usedAsPart')}</p>}
      {composite ? (
        <FormField label={t('specs.components')} hint={t('specs.componentsHint')} required>
          {(c) => (
            <MultiPicker<{ id: string; code: string; label: string }> {...c} items={pickable} value={components} onChange={setComponents} getKey={(x) => x.id} getLabel={(x) => x.label} getSearch={(x) => `${x.label} ${x.code}`}
              emptyText={t('module.itemNoMatch')} placeholder={t('module.itemSearchPlaceholder')} removeLabel={t('module.remove')} aria-label={t('specs.components')} alreadyText={t('create.alreadyAdded')} />
          )}
        </FormField>
      ) : (
        <>
          <FormField label={t('detail.unit')}>{(c) => <Input {...c} value={unit} onChange={(e) => setUnit(e.target.value)} />}</FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('specs.low')} hint={t('specs.boundHint')} error={boundsBad ? t('specs.boundsBad') : undefined}>{(c) => <Input {...c} inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} />}</FormField>
            <FormField label={t('specs.high')}>{(c) => <Input {...c} inputMode="decimal" value={high} onChange={(e) => setHigh(e.target.value)} />}</FormField>
          </div>
          <FormField label={t('specs.refText')} hint={t('specs.refTextHint')}>{(c) => <Input {...c} value={refText} onChange={(e) => setRefText(e.target.value)} />}</FormField>
          {apiMode && <LabRangesEditor value={ranges} onChange={setRanges} />}
        </>
      )}
    </ActionDialog>
  );
}
