import { describe, expect, it } from 'vitest';
import { treeRows, type OrgUnit } from './org-rules';
import { buildForest, countDescendants, defaultCollapsed, parentIds, visibleNodes } from './org-tree';

const u = (id: string, parentId: string | null, order = 0): OrgUnit => ({ id, code: id, name: id, parentId, active: true, order });
const units = [u('A', null), u('B', 'A', 0), u('C', 'A', 1), u('D', 'B'), u('E', null, 1)];

describe('org-tree', () => {
  it('reconstruit la forêt dans l\'ordre', () => {
    const forest = buildForest(treeRows(units));
    expect(forest.map((n) => n.unit.id)).toEqual(['A', 'E']);
    expect(forest[0]!.children.map((n) => n.unit.id)).toEqual(['B', 'C']);
    expect(forest[0]!.children[0]!.children.map((n) => n.unit.id)).toEqual(['D']);
    expect(countDescendants(forest[0]!)).toBe(3);
    expect(parentIds(forest)).toEqual(['A', 'B']);
  });
  it('un nœud replié cache ses descendants, sauf pendant une recherche', () => {
    const forest = buildForest(treeRows(units));
    expect(visibleNodes(forest, new Set(['A']), false).map((n) => n.unit.id)).toEqual(['A', 'E']);
    expect(visibleNodes(forest, new Set(['A']), true).map((n) => n.unit.id)).toEqual(['A', 'B', 'D', 'C', 'E']);
  });
  it('la recherche garde les ancêtres', () => {
    const forest = buildForest(treeRows(units, 'D'));
    expect(visibleNodes(forest, new Set(), false).map((n) => n.unit.id)).toEqual(['A', 'B', 'D']);
  });
  it('repli initial seulement pour les grandes structures', () => {
    const forest = buildForest(treeRows(units));
    expect(defaultCollapsed(forest, 5).size).toBe(0);
    const deep = buildForest(treeRows([u('A', null), u('B', 'A'), u('C', 'B'), u('D', 'C')]));
    expect([...defaultCollapsed(deep, 500)]).toEqual(['C']);
  });
});
