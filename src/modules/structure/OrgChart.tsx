import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Info, Pencil, Plus, Power } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { METRICS, chooseLayout, type LayoutMode, type PlacedNode } from './org-layout';
import { countDescendants } from './org-tree';
import { Highlight } from './Highlight';
import type { OrgViewProps } from './OrgViews';
import { PanZoom } from './PanZoom';

const MODE_KEY = 'health.structure.layout';
const MODES: readonly LayoutMode[] = ['auto', 'spread', 'compact'];
const readMode = (): LayoutMode => {
  try { const v = globalThis.localStorage?.getItem(MODE_KEY); return v === 'spread' || v === 'compact' ? v : 'auto'; } catch { return 'auto'; }
};
const ICON = 'inline-flex size-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground shadow-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40';

function Card({ placed, props }: { placed: PlacedNode; props: OrgViewProps }) {
  const { t } = useTranslation('administration');
  const { unit, depth } = placed.node;
  const level = props.levelOf(depth);
  const f = props.figures?.of(unit.id);
  const title = [unit.name, `${level} · ${unit.code}`, unit.head, f && props.figures ? `${t('structure.revenue.invoiced')} : ${props.figures.format(f.invoiced)}\n${t('structure.revenue.collected')} : ${props.figures.format(f.collected)}` : '', unit.active ? '' : t('structure.inactive')].filter(Boolean).join('\n');
  const found = props.query.trim() !== '' && placed.node.match;
  const tone = !unit.active ? 'border-dashed border-border bg-surface-muted opacity-70' : found ? 'border-warning bg-card ring-1 ring-warning' : depth === 0 ? 'border-primary bg-primary-soft' : 'border-border bg-card';
  const toggleLabel = t(placed.open ? 'structure.view.collapse' : 'structure.view.expand', { name: unit.name });
  const Chevron = placed.open ? ChevronDown : ChevronRight;
  return (
    <div className="group absolute" style={{ left: METRICS.pad + placed.x, top: METRICS.pad + placed.y, width: METRICS.nodeW, height: METRICS.nodeH }}>
      <div tabIndex={0} title={title} aria-label={`${unit.name}, ${level}`}
        className={`flex h-full flex-col justify-center overflow-hidden rounded-md border px-2 text-center shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary ${tone}`}>
        <p className={`line-clamp-2 text-xs leading-4 ${placed.node.match ? 'font-semibold' : 'font-medium'}`}><Highlight text={unit.name} query={props.query} /></p>
        {props.figures ? <p className="truncate text-[10px] font-medium leading-3 tabular-nums text-primary">{props.figures.format(f?.invoiced ?? 0)}</p>
          : <p className="truncate text-[10px] leading-3 text-muted-foreground">{unit.head ? <Highlight text={unit.head} query={props.query} /> : level}</p>}
      </div>
      <Can permission={P.administration.manageServices}>
        <div className="absolute -top-3 end-0 z-10 hidden gap-1 group-focus-within:flex group-hover:flex [@media(hover:none)]:flex" data-pz-ignore>
          <button type="button" className={ICON} title={t('structure.addChild')} aria-label={`${t('structure.addChild')} — ${unit.name}`} onClick={() => props.onAddChild(unit)}><Plus className="size-3" aria-hidden /></button>
          <button type="button" className={ICON} title={t('structure.edit')} aria-label={`${t('structure.edit')} — ${unit.name}`} onClick={() => props.onEdit(unit)}><Pencil className="size-3" aria-hidden /></button>
          <button type="button" className={ICON} disabled={props.busy} title={unit.active ? t('structure.deactivate') : t('structure.reactivate')} aria-label={`${unit.active ? t('structure.deactivate') : t('structure.reactivate')} — ${unit.name}`} onClick={() => props.onToggleActive(unit)}><Power className="size-3" aria-hidden /></button>
        </div>
      </Can>
      {placed.hasChildren && (
        <button type="button" aria-expanded={placed.open} aria-label={toggleLabel} title={toggleLabel} onClick={() => props.onToggleNode(unit.id)}
          className="absolute -bottom-2 left-1/2 z-10 inline-flex h-4 -translate-x-1/2 items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 text-[10px] leading-none text-muted-foreground hover:bg-surface-muted">
          <Chevron className="size-2.5" aria-hidden />{countDescendants(placed.node)}
        </button>
      )}
    </div>
  );
}

/**
 * Affichage « organigramme » : la disposition est calculée (voir org-layout) pour que l'ensemble tienne au mieux dans la zone, comme sur
 * une feuille : niveaux hauts étalés, niveaux bas suspendus ou répartis sur plusieurs rangées. Zoom et déplacement : voir PanZoom.
 */
export function OrgChartView(props: OrgViewProps & { onExpandAll: () => void; onCollapseAll: () => void }) {
  const { t } = useTranslation('administration');
  const holder = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<LayoutMode>(readMode);
  const [width, setWidth] = useState(1100);
  const [height, setHeight] = useState(620);
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const measure = (): void => { setWidth(Math.round(el.clientWidth / 40) * 40 || 1100); setHeight(Math.max(416, Math.round((window.innerHeight - 256) / 40) * 40)); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const layout = useMemo(() => chooseLayout(props.forest, props.collapsed, props.forceOpen, mode, { w: width, h: height }), [props.forest, props.collapsed, props.forceOpen, mode, width, height]);
  const choose = (next: LayoutMode): void => { setMode(next); try { globalThis.localStorage?.setItem(MODE_KEY, next); } catch { /* préférence non conservée */ } };
  if (props.forest.length === 0) return <p className="rounded-lg border border-border p-6 text-center text-sm text-muted-foreground">{t('structure.noMatch')}</p>;
  const w = layout.width + METRICS.pad * 2;
  const h = layout.height + METRICS.pad * 2;
  return (
    <div ref={holder}>
      <PanZoom label={t('structure.view.chart')} floor={0.3} className="h-[calc(100dvh-16rem)] min-h-[26rem]" overlay={(
        <>
          <div role="group" aria-label={t('structure.view.layout.label')} className="flex gap-1">
            {MODES.map((m) => <Button key={m} size="sm" variant={mode === m ? 'primary' : 'outline'} aria-pressed={mode === m} title={t(`structure.view.layout.${m}Hint`)} onClick={() => choose(m)}>{t(`structure.view.layout.${m}`)}</Button>)}
          </div>
          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
          <Button size="sm" variant="outline" title={t('structure.view.expandAll')} aria-label={t('structure.view.expandAll')} onClick={props.onExpandAll}><ChevronsUpDown className="size-4" aria-hidden /></Button>
          <Button size="sm" variant="outline" title={t('structure.view.collapseAll')} aria-label={t('structure.view.collapseAll')} onClick={props.onCollapseAll}><ChevronsDownUp className="size-4" aria-hidden /></Button>
          <span className="inline-flex size-8 items-center justify-center text-muted-foreground" title={t('structure.view.chartHint')} role="img" aria-label={t('structure.view.chartHint')}><Info className="size-4" aria-hidden /></span>
        </>
      )}>
        <div className="relative" style={{ width: w, height: h }}>
          <svg className="pointer-events-none absolute inset-0 text-border" width={w} height={h} fill="none" aria-hidden>
            <g transform={`translate(${METRICS.pad} ${METRICS.pad})`}><path d={layout.path} stroke="currentColor" strokeWidth={1.25} /></g>
          </svg>
          {layout.nodes.map((p) => <Card key={p.node.unit.id} placed={p} props={props} />)}
        </div>
      </PanZoom>
    </div>
  );
}
