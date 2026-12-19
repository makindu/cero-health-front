import { describe, expect, it } from 'vitest';
import { treeRows, type OrgUnit } from './org-rules';
import { ORG_TEMPLATES, flattenTemplate } from './org-templates';
import { METRICS, chooseLayout, fitScale, layoutChart } from './org-layout';
import { buildForest } from './org-tree';

const u = (id: string, parentId: string | null, order = 0): OrgUnit => ({ id, code: id, name: id, parentId, active: true, order });
const forestOf = (units: OrgUnit[]) => buildForest(treeRows(units));
const NONE = new Set<string>();
const SPREAD = { hangFrom: Number.POSITIVE_INFINITY, leafStack: false, rowWidth: Number.POSITIVE_INFINITY };

const template = (id: string): OrgUnit[] => flattenTemplate(ORG_TEMPLATES.find((t) => t.id === id)!, 'fr').map((f, i) => ({ id: f.code, code: f.code, name: f.name, parentId: f.parentCode || null, active: true, order: i }));

function overlaps(nodes: { x: number; y: number }[]): number {
  let count = 0;
  for (let i = 0; i < nodes.length; i += 1) for (let j = i + 1; j < nodes.length; j += 1) {
    const a = nodes[i]!; const b = nodes[j]!;
    if (a.x < b.x + METRICS.nodeW && b.x < a.x + METRICS.nodeW && a.y < b.y + METRICS.nodeH && b.y < a.y + METRICS.nodeH) count += 1;
  }
  return count;
}

describe('org-layout', () => {
  it("étale les enfants en ligne et centre le parent au-dessus", () => {
    const l = layoutChart(forestOf([u('A', null), u('B', 'A', 0), u('C', 'A', 1), u('D', 'A', 2)]), NONE, false, SPREAD);
    expect(l.width).toBe(3 * METRICS.nodeW + 2 * METRICS.gapX);
    const a = l.nodes.find((n) => n.node.unit.id === 'A')!;
    expect(a.x + METRICS.nodeW / 2).toBe(l.width / 2);
    expect(l.height).toBe(2 * METRICS.nodeH + METRICS.gapY);
  });
  it('suspend les enfants en liste verticale, bien plus étroite', () => {
    const units = [u('A', null), u('B', 'A', 0), u('C', 'A', 1), u('D', 'A', 2)];
    const hung = layoutChart(forestOf(units), NONE, false, { hangFrom: 1, leafStack: true, rowWidth: Number.POSITIVE_INFINITY });
    expect(hung.width).toBe(METRICS.indent + METRICS.nodeW);
    expect(hung.height).toBe(METRICS.nodeH + METRICS.hangGap + 3 * METRICS.nodeH + 2 * METRICS.siblingGap);
    expect(hung.nodes.every((n) => n.node.unit.id === 'A' || n.x === METRICS.indent)).toBe(true);
  });
  it('passe à la ligne : rangées multiples, parent à gauche, rien ne se chevauche', () => {
    const units = [u('A', null), ...['B', 'C', 'D', 'E', 'F', 'G'].map((id, i) => u(id, 'A', i)), u('B1', 'B'), u('B2', 'B'), u('E1', 'E')];
    const wrapped = layoutChart(forestOf(units), NONE, false, { hangFrom: 99, leafStack: false, rowWidth: 3 * METRICS.nodeW + 2 * METRICS.gapX + 1 });
    const flat = layoutChart(forestOf(units), NONE, false, SPREAD);
    expect(wrapped.width).toBeLessThan(flat.width);
    expect(wrapped.nodes).toHaveLength(units.length);
    expect(overlaps(wrapped.nodes)).toBe(0);
    expect(wrapped.nodes.find((n) => n.node.unit.id === 'A')!.x).toBe(0);
  });
  it('regroupe en une colonne les frères sans sous-unités, à côté de ceux qui en ont', () => {
    const units = [u('A', null), u('B', 'A', 0), u('C', 'A', 1), u('D', 'A', 2), u('E', 'A', 3), u('B1', 'B')];
    const v = { hangFrom: 99, leafStack: true, rowWidth: Number.POSITIVE_INFINITY };
    const l = layoutChart(forestOf(units), NONE, false, v);
    const at = (id: string) => l.nodes.find((n) => n.node.unit.id === id)!;
    expect(at('C').x).toBe(at('D').x);
    expect(at('E').x).toBe(at('D').x);
    expect(at('D').y).toBeGreaterThan(at('C').y);
    expect(at('B').y).toBe(at('C').y);
    expect(overlaps(l.nodes)).toBe(0);
    expect(l.width).toBeLessThan(layoutChart(forestOf(units), NONE, false, SPREAD).width);
  });
  it('les racines sans descendants se rangent à côté de la racine principale', () => {
    const units = [u('R', null, 0), u('R1', 'R', 0), u('R2', 'R', 1), u('R3', 'R', 2), u('R4', 'R', 3), u('S1', null, 1), u('S2', null, 2), u('S3', null, 3)];
    for (const v of [SPREAD, { hangFrom: 99, leafStack: true, rowWidth: Number.POSITIVE_INFINITY }]) {
      const l = layoutChart(forestOf(units), NONE, false, v);
      const root = l.nodes.find((n) => n.node.unit.id === 'R')!;
      for (const id of ['S1', 'S2', 'S3']) {
        const n = l.nodes.find((x) => x.node.unit.id === id)!;
        expect(n.y).toBe(0);
        expect(Math.abs(n.x - root.x)).toBeLessThan(4 * (METRICS.nodeW + METRICS.gapX));
      }
      expect(l.nodes).toHaveLength(units.length);
      expect(overlaps(l.nodes)).toBe(0);
    }
  });
  it('un nœud replié ne montre pas ses descendants', () => {
    const forest = forestOf([u('A', null), u('B', 'A'), u('C', 'B')]);
    expect(layoutChart(forest, new Set(['B']), false, SPREAD).nodes.map((n) => n.node.unit.id).sort()).toEqual(['A', 'B']);
    expect(layoutChart(forest, new Set(['B']), true, SPREAD).nodes).toHaveLength(3);
  });
  it.each(['rehab', 'hospital'])('le modèle %s : aucune boîte ne se chevauche, quelle que soit la disposition', (id) => {
    const forest = forestOf(template(id));
    for (const v of [SPREAD, { hangFrom: 1, leafStack: true, rowWidth: 600 }, { hangFrom: 2, leafStack: true, rowWidth: 900 }, { hangFrom: 3, leafStack: true, rowWidth: 400 }, { hangFrom: 9, leafStack: true, rowWidth: 1200 }]) {
      const l = layoutChart(forest, NONE, false, v);
      expect(l.nodes).toHaveLength(template(id).length);
      expect(overlaps(l.nodes)).toBe(0);
    }
  });
  it("le choix automatique rend l'organigramme au moins aussi grand que l'étalé", () => {
    const forest = forestOf(template('rehab'));
    for (const viewport of [{ w: 1200, h: 620 }, { w: 800, h: 600 }, { w: 390, h: 600 }]) {
      const spread = fitScale(layoutChart(forest, NONE, false, SPREAD), viewport);
      const auto = fitScale(chooseLayout(forest, NONE, false, 'auto', viewport), viewport);
      expect(auto).toBeGreaterThan(spread - 1e-9);
    }
  });
});
