import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import type { OrgUnit } from './org-rules';
import { countDescendants, visibleNodes, type OrgNode } from './org-tree';
import { Highlight } from './Highlight';

/** Montants par unité (cumul avec les sous-unités) quand l'affichage des recettes est activé. */
export interface OrgFigures {
  of: (unitId: string) => { invoiced: number; collected: number } | undefined;
  format: (minor: number) => string;
}

export interface OrgViewProps {
  /** Recettes affichées (mode « Recettes ») ; absent = structure seule. */
  figures?: OrgFigures;
  forest: readonly OrgNode[];
  collapsed: ReadonlySet<string>;
  /** Pendant une recherche, tout est déplié pour montrer les résultats. */
  forceOpen: boolean;
  /** Recherche en cours : les parties trouvées sont mises en couleur. */
  query: string;
  levelOf: (depth: number) => string;
  onToggleNode: (id: string) => void;
  onAddChild: (unit: OrgUnit) => void;
  onEdit: (unit: OrgUnit) => void;
  onToggleActive: (unit: OrgUnit) => void;
  busy: boolean;
}

function NodeToggle({ node, open, onToggle }: { node: OrgNode; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation('administration');
  const label = t(open ? 'structure.view.collapse' : 'structure.view.expand', { name: node.unit.name });
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <button type="button" aria-expanded={open} aria-label={label} title={label} onClick={onToggle}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary">
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

/** Affichage « arbre » : liste indentée, dépliable, avec les mêmes actions que le tableau. */
export function OrgTreeView({ forest, collapsed, forceOpen, query, levelOf, onToggleNode, onAddChild, onEdit, onToggleActive, busy, figures }: OrgViewProps) {
  const { t } = useTranslation('administration');
  const nodes = visibleNodes(forest, collapsed, forceOpen);
  if (nodes.length === 0) return <p className="rounded-lg border border-border p-6 text-center text-sm text-muted-foreground">{t('structure.noMatch')}</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card" aria-label={t('structure.title')}>
      {nodes.map((n) => {
        const open = forceOpen || !collapsed.has(n.unit.id);
        return (
          <li key={n.unit.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2" style={{ paddingInlineStart: `${12 + n.depth * 24}px` }}>
            {n.children.length > 0 ? <NodeToggle node={n} open={open} onToggle={() => onToggleNode(n.unit.id)} /> : <span className="inline-block size-6 shrink-0" aria-hidden />}
            <div className="min-w-48 flex-1">
              <p className={`text-sm ${n.match ? 'font-medium' : ''} ${n.unit.active ? '' : 'text-muted-foreground'}`}><Highlight text={n.unit.name} query={query} /></p>
              <p className="text-xs text-muted-foreground">
                {levelOf(n.depth)} · <code><Highlight text={n.unit.code} query={query} /></code>{n.unit.head ? <> · <Highlight text={n.unit.head} query={query} /></> : ''}{n.children.length > 0 ? ` · ${t('structure.view.subUnits', { count: countDescendants(n) })}` : ''}
              </p>
            </div>
            {figures && (() => {
              const f = figures.of(n.unit.id);
              return (
                <p className="text-end text-xs tabular-nums" title={t('structure.revenue.cumulHint')}>
                  <span className="block font-medium">{figures.format(f?.invoiced ?? 0)}</span>
                  <span className="block text-muted-foreground">{figures.format(f?.collected ?? 0)}</span>
                </p>
              );
            })()}
            {!n.unit.active && <StatusBadge tone="neutral">{t('structure.inactive')}</StatusBadge>}
            <Can permission={P.administration.manageServices}>
              <span className="flex flex-wrap justify-end gap-1">
                <Button size="sm" variant="outline" onClick={() => onAddChild(n.unit)}>{t('structure.addChild')}</Button>
                <Button size="sm" variant="outline" onClick={() => onEdit(n.unit)}>{t('structure.edit')}</Button>
                <Button size="sm" variant="outline" loading={busy} onClick={() => onToggleActive(n.unit)}>{n.unit.active ? t('structure.deactivate') : t('structure.reactivate')}</Button>
              </span>
            </Can>
          </li>
        );
      })}
    </ul>
  );
}
