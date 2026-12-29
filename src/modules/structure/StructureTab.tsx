import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronsDownUp, ChevronsUpDown, Coins, Download, FileSpreadsheet, LayoutTemplate, Layers, Link2, ListTree, Network, Plus, Settings2, Table, TriangleAlert, Upload } from 'lucide-react';
import { ActionMenu, type MenuEntry } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { Select, Textarea } from '@/components/forms/controls';
import { decimalsOf, formatMoney, money } from '@/core/money/money';
import { FormField } from '@/components/forms/form-field';
import { SearchInput } from '@/components/forms/search-input';
import { Can, usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { XLSX_MIME, downloadBytes } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { ActionDialog } from '../finance/ActionDialog';
import { DEFAULT_LEVELS, MAX_DEPTH, treeRows, type OrgUnit, type TreeRow } from './org-rules';
import { unitsToRows } from './org-sheet';
import { orgSource } from './org-service';
import { OrgImportDialog } from './OrgImportDialog';
import { buildForest, defaultCollapsed, parentIds } from './org-tree';
import { CanEditStructure } from './CanEditStructure';
import { Highlight } from './Highlight';
import { LinksDialog } from './LinksDialog';
import { presetRange, type PeriodPreset } from './periods';
import { OrgChartView } from './OrgChart';
import { OrgTreeView, type OrgFigures } from './OrgViews';
import { TemplateDialog } from './TemplateDialog';
import { UnitFormDialog } from './UnitFormDialog';
import { STRUCTURE_EDITABLE, STRUCTURE_LINKS_AVAILABLE, useOrgMutation, useOrgSnapshot, useRevenue } from './use-structure';

const PER_PAGE = 50;
const VIEW_KEY = 'health.structure.view';
type View = 'table' | 'tree' | 'chart';
const PRESETS: readonly PeriodPreset[] = ['today', 'thisMonth', 'lastMonth', 'thisYear'];

function readView(): View {
  try { const v = globalThis.localStorage?.getItem(VIEW_KEY); return v === 'tree' || v === 'chart' ? v : 'table'; } catch { return 'table'; }
}
function writeView(view: View): void {
  try { globalThis.localStorage?.setItem(VIEW_KEY, view); } catch { /* préférence non conservée */ }
}

/** Info-bulle d'un bouton à icône : visible au survol ET au focus clavier (l'attribut `title` natif n'apparaît pas au clavier). */
function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span role="tooltip" className="pointer-events-none absolute end-0 top-full z-40 mt-1 hidden whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-popover group-focus-within:block group-hover:block">{text}</span>
    </span>
  );
}

/** Structure organisationnelle de l'établissement : niveaux au choix, arbre éditable, modèles, import et export Excel. */
export function StructureTab() {
  const { t, i18n } = useTranslation('administration');
  const snap = useOrgSnapshot();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View>(readView);
  /** `null` = repli par défaut (calculé selon la taille de la structure) tant que la personne n'a rien replié ni déplié. */
  const [collapsedState, setCollapsedState] = useState<Set<string> | null>(null);
  const [form, setForm] = useState<{ unit?: OrgUnit; parentId?: string | null } | null>(null);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const { can } = usePermissions();
  const [linksOpen, setLinksOpen] = useState(false);
  const [revenueOn, setRevenueOn] = useState(false);
  const [preset, setPreset] = useState<PeriodPreset>('thisMonth');
  const [currencyChoice, setCurrencyChoice] = useState('');
  const units = snap.data?.units ?? [];
  const lang = i18n.language === 'en' ? 'en' : i18n.language === 'sw' ? 'sw' : 'fr';
  const levels = snap.data && snap.data.levels.length > 0 ? snap.data.levels : [...DEFAULT_LEVELS[lang]];
  const levelOf = (depth: number): string => levels[depth] ?? t('structure.level', { n: depth + 1 });
  const rows = useMemo(() => treeRows(units, query), [units, query]);
  const forest = useMemo(() => buildForest(rows), [rows]);
  const allForest = useMemo(() => (query.trim() === '' ? forest : buildForest(treeRows(units))), [forest, query, units]);
  const collapsed = useMemo(() => collapsedState ?? defaultCollapsed(allForest, units.length), [collapsedState, allForest, units.length]);
  const toggleNode = (id: string): void => setCollapsedState((prev) => { const next = new Set(prev ?? collapsed); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const chooseView = (next: View): void => { setView(next); writeView(next); };
  const shown = rows.slice((Math.min(page, Math.max(1, Math.ceil(rows.length / PER_PAGE))) - 1) * PER_PAGE, Math.min(page, Math.max(1, Math.ceil(rows.length / PER_PAGE))) * PER_PAGE);
  const toggle = useOrgMutation(({ id, active }: { id: string; active: boolean }) => orgSource.setActive(id, active), { successTitle: t('structure.done.state') });
  const saveLevels = useOrgMutation((labels: string[]) => orgSource.saveLevels(labels), { successTitle: t('structure.done.levels'), onDone: () => setLevelsOpen(false) });
  const [levelsText, setLevelsText] = useState('');

  // Recettes par unité (mode « Recettes ») : montants cumulés avec les sous-unités, dans une seule devise à la fois.
  const range = useMemo(() => presetRange(preset, new Date()), [preset]);
  const revenue = useRevenue(range, revenueOn);
  const currencies = revenue.data?.currencies ?? [];
  const current = currencies.find((c) => c.currency === currencyChoice) ?? currencies[0];
  const fmt = (minor: number): string => formatMoney(money(minor, current?.currency ?? 'USD'), i18n.language);
  const figures: OrgFigures | undefined = revenueOn && current ? { of: (id) => current.total[id], format: fmt } : undefined;

  const exportXlsx = (): void => {
    const ordered = treeRows(units);
    const header = ['code', 'name', 'parent', 'head', 'level', 'status'].map((k) => t(`structure.export.header.${k}`));
    let body: (string | number)[][] = unitsToRows(units, ordered, levelOf, t('structure.active'), t('structure.inactive'));
    if (figures && current) {
      const scale = 10 ** decimalsOf(current.currency);
      header.push(`${t('structure.revenue.invoiced')} (${current.currency})`, `${t('structure.revenue.collected')} (${current.currency})`);
      body = body.map((r, i) => { const f = current.total[ordered[i]!.unit.id]; return [...r, (f?.invoiced ?? 0) / scale, (f?.collected ?? 0) / scale]; });
      body.push([t('structure.revenue.unassigned'), '', '', '', '', '', current.none.invoiced / scale, current.none.collected / scale]);
    }
    downloadBytes(`${t('structure.export.file')}.xlsx`, buildXlsx(t('structure.export.sheet'), [header, ...body]), XLSX_MIME);
  };

  /** Réglages regroupés en un seul menu ; le sous-menu « Données » rassemble modèles, import et export. */
  const manage = can(P.administration.manageStructure) && STRUCTURE_EDITABLE;
  const menuItems: MenuEntry[] = [
    { id: 'links', label: t('structure.links.open'), icon: <Link2 className="size-4" />, hidden: !manage || !STRUCTURE_LINKS_AVAILABLE, onSelect: () => setLinksOpen(true) },
    { id: 'levels', label: t('structure.levelsButton', { count: levels.length }), icon: <Layers className="size-4" />, hidden: !manage, onSelect: () => { setLevelsText(levels.join('\n')); setLevelsOpen(true); } },
    {
      id: 'data', label: t('structure.menu.data'), icon: <FileSpreadsheet className="size-4" />, separatorBefore: true,
      children: [
        { id: 'template', label: t('structure.template.open'), icon: <LayoutTemplate className="size-4" />, hidden: !manage, onSelect: () => setTemplateOpen(true) },
        { id: 'import', label: t('structure.import.open'), icon: <Upload className="size-4" />, hidden: !manage, onSelect: () => setImportOpen(true) },
        { id: 'export', label: t('structure.export.button'), icon: <Download className="size-4" />, disabled: units.length === 0, onSelect: exportXlsx },
      ],
    },
  ];

  const columns: Column<TreeRow>[] = [
    {
      id: 'name', header: t('structure.columns.name'), primary: true,
      cell: (r) => (
        <span style={{ paddingInlineStart: `${r.depth * 20}px` }} className={r.unit.active ? 'inline-block' : 'inline-block text-muted-foreground'}>
          {r.depth > 0 && <span aria-hidden className="me-1 text-muted-foreground">└</span>}
          <span className={r.match ? 'font-medium' : ''}><Highlight text={r.unit.name} query={query} /></span>
        </span>
      ),
    },
    { id: 'code', header: t('structure.columns.code'), cell: (r) => <code className="text-xs"><Highlight text={r.unit.code} query={query} /></code> },
    { id: 'level', header: t('structure.columns.level'), cell: (r) => levelOf(r.depth) },
    { id: 'head', header: t('structure.columns.head'), cell: (r) => (r.unit.head ? <Highlight text={r.unit.head} query={query} /> : '—') },
    ...(figures ? [
      { id: 'invoiced', header: t('structure.revenue.invoiced'), cell: (r: TreeRow) => <span className="tabular-nums">{figures.format(figures.of(r.unit.id)?.invoiced ?? 0)}</span> },
      { id: 'collected', header: t('structure.revenue.collected'), cell: (r: TreeRow) => <span className="tabular-nums">{figures.format(figures.of(r.unit.id)?.collected ?? 0)}</span> },
    ] : []),
    { id: 'status', header: t('structure.columns.status'), cell: (r) => <StatusBadge tone={r.unit.active ? 'success' : 'neutral'}>{r.unit.active ? t('structure.active') : t('structure.inactive')}</StatusBadge> },
    {
      id: 'actions', header: '',
      cell: (r) => (
        <CanEditStructure>
          <span className="flex flex-wrap justify-end gap-1">
            <Button size="sm" variant="outline" onClick={() => setForm({ parentId: r.unit.id })}>{t('structure.addChild')}</Button>
            <Button size="sm" variant="outline" onClick={() => setForm({ unit: r.unit })}>{t('structure.edit')}</Button>
            <Button size="sm" variant="outline" loading={toggle.isPending} onClick={() => toggle.mutate({ id: r.unit.id, active: !r.unit.active })}>{r.unit.active ? t('structure.deactivate') : t('structure.reactivate')}</Button>
          </span>
        </CanEditStructure>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full min-w-56 sm:w-72"><SearchInput label={t('structure.search')} placeholder={t('structure.search')} value={query} onChange={(v) => { setQuery(v); setPage(1); }} /></div>
        {units.length > 0 && (
          <div role="group" aria-label={t('structure.view.label')} className="flex gap-1">
            {([['table', Table], ['tree', ListTree], ['chart', Network]] as const).map(([id, Icon]) => (
              <Tip key={id} text={t(`structure.view.${id}`)}>
                <Button variant={view === id ? 'primary' : 'outline'} aria-pressed={view === id} aria-label={t(`structure.view.${id}`)} onClick={() => chooseView(id)}><Icon className="size-4" aria-hidden /></Button>
              </Tip>
            ))}
          </div>
        )}
        {view === 'tree' && units.length > 0 && (
          <div className="flex gap-1">
            <Button variant="outline" title={t('structure.view.expandAll')} aria-label={t('structure.view.expandAll')} onClick={() => setCollapsedState(new Set())}><ChevronsUpDown className="size-4" aria-hidden /></Button>
            <Button variant="outline" title={t('structure.view.collapseAll')} aria-label={t('structure.view.collapseAll')} onClick={() => setCollapsedState(new Set(parentIds(allForest)))}><ChevronsDownUp className="size-4" aria-hidden /></Button>
          </div>
        )}
        <p className="text-sm text-muted-foreground" role="status">{t('structure.count', { count: units.length })}</p>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Can permission={P.reports.view}>
            {STRUCTURE_LINKS_AVAILABLE && <Button variant={revenueOn ? 'primary' : 'outline'} aria-pressed={revenueOn} leftIcon={<Coins className="size-4" />} title={t('structure.revenue.hint')} onClick={() => setRevenueOn((v) => !v)}>{t('structure.revenue.toggle')}</Button>}
          </Can>
          <ActionMenu label={t('structure.menu.label')} trigger={<><Settings2 className="size-4" aria-hidden />{t('structure.menu.label')}</>} items={menuItems} />
          <CanEditStructure>
            <Tip text={t('structure.add')}><Button aria-label={t('structure.add')} onClick={() => setForm({ parentId: null })}><Plus className="size-4" aria-hidden /></Button></Tip>
          </CanEditStructure>
        </div>
      </div>

      {revenueOn && units.length > 0 && (
        <Card>
          <div className="space-y-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label={t('structure.revenue.period')} className="w-44" value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)}>
                {PRESETS.map((p) => <option key={p} value={p}>{t(`structure.revenue.presets.${p}`)}</option>)}
              </Select>
              {currencies.length > 1 && (
                <Select aria-label={t('structure.revenue.currency')} className="w-28" value={current?.currency ?? ''} onChange={(e) => setCurrencyChoice(e.target.value)}>
                  {currencies.map((c) => <option key={c.currency} value={c.currency}>{c.currency}</option>)}
                </Select>
              )}
              <p className="text-xs text-muted-foreground">{t('structure.revenue.range', { from: range.from, to: range.to })}</p>
            </div>
            {revenue.isPending ? <p className="text-sm text-muted-foreground" role="status">{t('structure.revenue.loading')}</p>
              : !current ? <p className="text-sm text-muted-foreground" role="status">{t('structure.revenue.empty')}</p>
              : (
                <div className="space-y-1" role="status">
                  <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
                    <span>{t('structure.revenue.invoiced')} : <strong>{fmt(current.grand.invoiced)}</strong></span>
                    <span>{t('structure.revenue.collected')} : <strong>{fmt(current.grand.collected)}</strong></span>
                  </p>
                  {(current.none.invoiced !== 0 || current.none.collected !== 0) && (
                    <p className="flex items-start gap-1 text-xs text-warning-ink"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>{t('structure.revenue.unassignedLine', { invoiced: fmt(current.none.invoiced), collected: fmt(current.none.collected) })} <button type="button" className="underline" onClick={() => setLinksOpen(true)}>{t('structure.revenue.fixLinks')}</button></span></p>
                  )}
                  {current.basis.live > 0 && <p className="text-xs text-muted-foreground">{t('structure.revenue.liveNote', { count: current.basis.live })}</p>}
                  <p className="text-xs text-muted-foreground">{t('structure.revenue.cumulHint')}</p>
                </div>
              )}
          </div>
        </Card>
      )}

      {snap.isSuccess && units.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-3 p-8 text-center">
            <FileSpreadsheet className="size-8 text-muted-foreground" aria-hidden />
            <p className="font-medium">{t('structure.empty')}</p>
            <p className="max-w-xl text-sm text-muted-foreground">{t(STRUCTURE_EDITABLE ? 'structure.emptyHint' : 'structure.emptyInCore')}</p>
          </div>
        </Card>
      ) : (
        <>
          {view === 'table' && (
        <DataTable caption={t('structure.title')} columns={columns} rows={shown} getRowId={(r) => r.unit.id} loading={snap.isPending} emptyTitle={t('structure.noMatch')}
          pagination={{ page: Math.min(page, Math.max(1, Math.ceil(rows.length / PER_PAGE))), perPage: PER_PAGE, total: rows.length, onPageChange: setPage }} />
          )}
          {view !== 'table' && (() => {
            const viewProps = { ...(figures ? { figures } : {}), forest, collapsed, forceOpen: query.trim() !== '', query, levelOf, onToggleNode: toggleNode, onAddChild: (unit: OrgUnit) => setForm({ parentId: unit.id }), onEdit: (unit: OrgUnit) => setForm({ unit }), onToggleActive: (unit: OrgUnit) => toggle.mutate({ id: unit.id, active: !unit.active }), busy: toggle.isPending };
            return view === 'tree' ? <OrgTreeView {...viewProps} /> : <OrgChartView {...viewProps} onExpandAll={() => setCollapsedState(new Set())} onCollapseAll={() => setCollapsedState(new Set(parentIds(allForest)))} />;
          })()}
        </>
      )}

      {form && <UnitFormDialog key={form.unit?.id ?? `new-${form.parentId ?? 'root'}`} units={units} unit={form.unit} parentId={form.parentId} levelOf={levelOf} onClose={() => setForm(null)} />}
      {templateOpen && <TemplateDialog empty={units.length === 0} onClose={() => setTemplateOpen(false)} />}
      {linksOpen && <LinksDialog units={units} onClose={() => setLinksOpen(false)} />}
      {importOpen && <OrgImportDialog existing={units} onClose={() => setImportOpen(false)} />}
      {levelsOpen && (
        <ActionDialog open onClose={() => setLevelsOpen(false)} title={t('structure.levelsTitle')} description={t('structure.levelsHint', { max: MAX_DEPTH })} submitLabel={t('structure.levelsSave')}
          pending={saveLevels.isPending} canSubmit={levelsText.split('\n').some((l) => l.trim() !== '')} onSubmit={() => saveLevels.mutate(levelsText.split('\n'))}>
          <FormField label={t('structure.levelsField')} hint={t('structure.levelsFieldHint')}>{(c) => <Textarea {...c} rows={6} value={levelsText} onChange={(e) => setLevelsText(e.target.value)} />}</FormField>
        </ActionDialog>
      )}
    </div>
  );
}
