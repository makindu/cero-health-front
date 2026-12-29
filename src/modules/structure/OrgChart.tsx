import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Info, Pencil, Plus, Power, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CanEditStructure } from './CanEditStructure';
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
/**
 * Cartes d'organigramme : reproduction des références visuelles validées (clair et sombre). Toutes les couleurs viennent des
 * variables `--org-*` (styles/tokens.css) : fond, carte, bordure, textes, liens, badges, couleurs de niveau. La racine est pleine (dégradé sarcelle).
 * Niveaux : 1 vert pétrole (racine), 2 bleu, 3 violet, 4 orange, 5 ardoise.
 */
const ROOT_BACKGROUND = 'linear-gradient(135deg, #0f766e 0%, #0d9488 100%)';
const levelColor = (depth: number): string => `var(--org-level-${Math.min(depth, 4)})`;
const ICON = 'inline-flex size-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground shadow-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40';

function Card({ placed, props }: { placed: PlacedNode; props: OrgViewProps }) {
  const { t } = useTranslation('administration');
  const { unit, depth } = placed.node;
  const level = props.levelOf(depth);
  const f = props.figures?.of(unit.id);
  const title = [unit.name, `${level} · ${unit.code}`, unit.head, f && props.figures ? `${t('structure.revenue.invoiced')} : ${props.figures.format(f.invoiced)}\n${t('structure.revenue.collected')} : ${props.figures.format(f.collected)}` : '', unit.active ? '' : t('structure.inactive')].filter(Boolean).join('\n');
  const found = props.query.trim() !== '' && placed.node.match;
  const root = depth === 0 && unit.active;
  const accent = unit.active ? levelColor(depth) : 'var(--org-inactive)';
  const toggleLabel = t(placed.open ? 'structure.view.collapse' : 'structure.view.expand', { name: unit.name });
  const Chevron = placed.open ? ChevronDown : ChevronRight;
  const sub = unit.head ? <Highlight text={unit.head} query={props.query} /> : level;
  const surface: CSSProperties = root
    ? { background: ROOT_BACKGROUND, color: '#ffffff', border: '1px solid rgb(255 255 255 / 0.25)', boxShadow: 'var(--org-shadow)' }
    : { background: unit.active ? 'var(--org-card)' : 'transparent', color: 'var(--org-text)', border: `1px ${unit.active ? 'solid' : 'dashed'} var(--org-card-border)`, boxShadow: unit.active ? 'var(--org-shadow)' : 'none', opacity: unit.active ? 1 : 0.75 };
  const badge: CSSProperties = root ? { background: 'rgb(255 255 255 / 0.22)', color: '#ffffff' } : { background: 'var(--org-badge-bg)', color: 'var(--org-badge-text)' };
  return (
    <div className="group absolute" style={{ left: METRICS.pad + placed.x, top: METRICS.pad + placed.y, width: METRICS.nodeW, height: METRICS.nodeH }}>
      <div tabIndex={0} title={title} aria-label={`${unit.name}, ${level}`} style={surface}
        className={`relative flex h-full flex-col justify-center overflow-hidden rounded-lg py-1 pe-2 ps-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-primary${found ? ' ring-2 ring-amber-500 ring-offset-2 ring-offset-background' : ''}`}>
        {!root && <span aria-hidden className="absolute bottom-2 start-2 top-2 w-1 rounded-full" style={{ background: accent }} />}
        <p className={`line-clamp-2 text-[14px] leading-[1.2rem] ${placed.node.match ? 'font-bold' : 'font-semibold'}`}><Highlight text={unit.name} query={props.query} /></p>
        <div className="flex items-center justify-between gap-1">
          {props.figures
            ? <p className="truncate text-[12px] font-medium leading-4 tabular-nums">{props.figures.format(f?.invoiced ?? 0)}</p>
            : <p className="min-w-0 truncate text-[12px] leading-4" style={{ color: root ? 'rgb(255 255 255 / 0.9)' : 'var(--org-text-muted)' }}>{sub}</p>}
          {placed.hasChildren && (
            <button type="button" aria-expanded={placed.open} aria-label={toggleLabel} title={toggleLabel} onClick={() => props.onToggleNode(unit.id)} data-pz-ignore style={badge}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-px text-[12px] font-bold leading-4 focus-visible:outline-2 focus-visible:outline-primary">
              <Chevron className="size-3" aria-hidden /><Users className="size-3" aria-hidden />{countDescendants(placed.node)}
            </button>
          )}
        </div>
      </div>
      <CanEditStructure>
        <div className="absolute -top-3 end-0 z-10 hidden gap-1 group-focus-within:flex group-hover:flex [@media(hover:none)]:flex" data-pz-ignore>
          <button type="button" className={ICON} title={t('structure.addChild')} aria-label={`${t('structure.addChild')} — ${unit.name}`} onClick={() => props.onAddChild(unit)}><Plus className="size-3" aria-hidden /></button>
          <button type="button" className={ICON} title={t('structure.edit')} aria-label={`${t('structure.edit')} — ${unit.name}`} onClick={() => props.onEdit(unit)}><Pencil className="size-3" aria-hidden /></button>
          <button type="button" className={ICON} disabled={props.busy} title={unit.active ? t('structure.deactivate') : t('structure.reactivate')} aria-label={`${unit.active ? t('structure.deactivate') : t('structure.reactivate')} — ${unit.name}`} onClick={() => props.onToggleActive(unit)}><Power className="size-3" aria-hidden /></button>
        </div>
      </CanEditStructure>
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
      <PanZoom label={t('structure.view.chart')} floor={0.75} canvas="bg-[var(--org-bg)]" className="h-[calc(100dvh-16rem)] min-h-[26rem]" overlay={(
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
          <svg className="pointer-events-none absolute inset-0" style={{ color: 'var(--org-line)' }} width={w} height={h} fill="none" aria-hidden>
            <g transform={`translate(${METRICS.pad} ${METRICS.pad})`}><path d={layout.path} stroke="currentColor" strokeWidth={2} /></g>
          </svg>
          {layout.nodes.map((p) => <Card key={p.node.unit.id} placed={p} props={props} />)}
        </div>
      </PanZoom>
    </div>
  );
}
