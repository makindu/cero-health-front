/** Forêt d'unités pour les affichages « arbre » et « organigramme » (pur, sans stockage ni interface). */
import type { OrgUnit, TreeRow } from './org-rules';

export interface OrgNode { unit: OrgUnit; depth: number; match: boolean; children: OrgNode[] }

/** Au-delà de ce nombre d'unités, les niveaux profonds démarrent repliés pour garder l'écran lisible. */
export const BIG_TREE = 150;

/** Reconstruit la forêt à partir de lignes déjà ordonnées « parents avant enfants » (sortie de `treeRows`). */
export function buildForest(rows: readonly TreeRow[]): OrgNode[] {
  const roots: OrgNode[] = [];
  const stack: OrgNode[] = [];
  for (const row of rows) {
    const node: OrgNode = { unit: row.unit, depth: row.depth, match: row.match, children: [] };
    const parent = row.depth > 0 ? stack[row.depth - 1] : undefined;
    (parent ? parent.children : roots).push(node);
    stack.length = Math.min(stack.length, row.depth);
    stack[row.depth] = node;
  }
  return roots;
}

/** Nœuds visibles dans l'ordre d'affichage : un nœud replié cache ses descendants (sauf recherche en cours). */
export function visibleNodes(forest: readonly OrgNode[], collapsed: ReadonlySet<string>, forceOpen: boolean): OrgNode[] {
  const out: OrgNode[] = [];
  const walk = (nodes: readonly OrgNode[]): void => {
    for (const n of nodes) {
      out.push(n);
      if (n.children.length > 0 && (forceOpen || !collapsed.has(n.unit.id))) walk(n.children);
    }
  };
  walk(forest);
  return out;
}

export function parentIds(forest: readonly OrgNode[]): string[] {
  const out: string[] = [];
  const walk = (nodes: readonly OrgNode[]): void => { for (const n of nodes) { if (n.children.length > 0) { out.push(n.unit.id); walk(n.children); } } };
  walk(forest);
  return out;
}

export function countDescendants(node: OrgNode): number {
  return node.children.reduce((sum, c) => sum + 1 + countDescendants(c), 0);
}

/** Repli initial : rien de replié pour une petite structure ; pour une grande, on garde les 3 premiers niveaux ouverts. */
export function defaultCollapsed(forest: readonly OrgNode[], total: number): Set<string> {
  if (total <= BIG_TREE) return new Set();
  const out = new Set<string>();
  const walk = (nodes: readonly OrgNode[]): void => { for (const n of nodes) { if (n.children.length > 0) { if (n.depth >= 2) out.add(n.unit.id); walk(n.children); } } };
  walk(forest);
  return out;
}
