/**
 * Disposition d'un organigramme, calculée (pas laissée au navigateur) : comme sur une feuille A4, les niveaux hauts s'étalent en largeur
 * et les niveaux bas se « suspendent » en liste verticale sous leur parent. Le choix est automatique : on retient la disposition qui
 * rend l'ensemble le plus grand possible dans la zone d'affichage. Module pur (aucun navigateur) : testé sans écran.
 */
import type { OrgNode } from './org-tree';

export interface LayoutMetrics { nodeW: number; nodeH: number; gapX: number; gapY: number; indent: number; hangGap: number; siblingGap: number; pad: number }
export const METRICS: LayoutMetrics = { nodeW: 148, nodeH: 54, gapX: 12, gapY: 28, indent: 24, hangGap: 18, siblingGap: 8, pad: 24 };

export interface PlacedNode { node: OrgNode; x: number; y: number; hasChildren: boolean; open: boolean }
export interface ChartLayout { width: number; height: number; nodes: PlacedNode[]; path: string; variant: Variant }
/** `hangFrom` : profondeur à partir de laquelle les enfants se suspendent ; `leafStack` : des enfants sans descendants se suspendent toujours ; `rowWidth` : largeur à partir de laquelle une rangée d'enfants passe à la ligne. */
export interface Variant { hangFrom: number; leafStack: boolean; rowWidth: number }
export type LayoutMode = 'auto' | 'spread' | 'compact';

interface Measured { node: OrgNode; kids: Measured[]; rows: Measured[][]; hang: boolean; open: boolean; w: number; h: number; group?: boolean }

const isLeaf = (k: Measured): boolean => k.node.children.length === 0;

/** Frères sans sous-unités : une seule colonne serrée (bloc), au lieu d'autant de boîtes éparpillées sur la ligne. */
function leafGroup(leaves: Measured[], m: LayoutMetrics): Measured {
  return { node: (leaves[0] as Measured).node, kids: leaves, rows: [], hang: true, open: true, group: true, w: m.indent + m.nodeW, h: leaves.length * m.nodeH + m.siblingGap * (leaves.length - 1) };
}

function measure(node: OrgNode, collapsed: ReadonlySet<string>, forceOpen: boolean, v: Variant, m: LayoutMetrics): Measured {
  const open = forceOpen || !collapsed.has(node.unit.id);
  const kids = open ? node.children.map((c) => measure(c, collapsed, forceOpen, v, m)) : [];
  if (kids.length === 0) return { node, kids, rows: [], hang: false, open, w: m.nodeW, h: m.nodeH };
  const hang = node.depth >= v.hangFrom || (v.leafStack && kids.every((k) => k.kids.length === 0));
  if (hang) {
    const w = Math.max(m.nodeW, m.indent + Math.max(...kids.map((k) => k.w)));
    const h = m.nodeH + m.hangGap + kids.reduce((s, k) => s + k.h, 0) + m.siblingGap * (kids.length - 1);
    return { node, kids, rows: [], hang, open, w, h };
  }
  // Frères sans sous-unités regroupés en une colonne, à côté des frères qui en ont.
  let units = kids;
  if (v.leafStack) {
    const leaves = kids.filter(isLeaf);
    if (leaves.length >= 2 && leaves.length < kids.length) units = [...kids.filter((k) => !isLeaf(k)), leafGroup(leaves, m)];
  }
  // Rangées d'enfants : on passe à la ligne dès que la rangée dépasse la largeur voulue.
  const rows: Measured[][] = [];
  let current: Measured[] = [];
  let currentW = 0;
  for (const k of units) {
    const next = currentW + (current.length > 0 ? m.gapX : 0) + k.w;
    if (current.length > 0 && next > v.rowWidth) { rows.push(current); current = []; currentW = 0; }
    currentW += (current.length > 0 ? m.gapX : 0) + k.w;
    current.push(k);
  }
  rows.push(current);
  const rowW = (r: Measured[]): number => r.reduce((a, k) => a + k.w, 0) + m.gapX * (r.length - 1);
  const rowH = (r: Measured[]): number => Math.max(...r.map((k) => k.h));
  if (rows.length === 1) {
    return { node, kids: units, rows, hang, open, w: Math.max(m.nodeW, rowW(rows[0] as Measured[])), h: m.nodeH + m.gapY + rowH(rows[0] as Measured[]) };
  }
  return { node, kids: units, rows, hang, open, w: Math.max(m.nodeW, m.indent + Math.max(...rows.map(rowW))), h: m.nodeH + rows.reduce((a, r) => a + m.gapY + rowH(r), 0) };
}

function place(mm: Measured, x: number, y: number, m: LayoutMetrics, out: PlacedNode[], edges: string[]): { nodeX: number; cx: number } {
  if (mm.group) {
    const spineX = x + m.indent / 2;
    let cursor = y;
    let lastMid = y;
    for (const leaf of mm.kids) {
      out.push({ node: leaf.node, x: x + m.indent, y: cursor, hasChildren: false, open: leaf.open });
      lastMid = cursor + m.nodeH / 2;
      edges.push(`M${spineX} ${lastMid}H${x + m.indent}`);
      cursor += m.nodeH + m.siblingGap;
    }
    edges.push(`M${spineX} ${y}V${lastMid}`);
    return { nodeX: x, cx: spineX };
  }
  const hasChildren = mm.node.children.length > 0;
  if (mm.kids.length === 0) {
    out.push({ node: mm.node, x, y, hasChildren, open: mm.open });
    return { nodeX: x, cx: x + m.nodeW / 2 };
  }
  if (mm.hang) {
    out.push({ node: mm.node, x, y, hasChildren, open: mm.open });
    const spineX = x + m.indent / 2;
    let cursor = y + m.nodeH + m.hangGap;
    let lastMid = y + m.nodeH;
    for (const kid of mm.kids) {
      const placed = place(kid, x + m.indent, cursor, m, out, edges);
      const mid = cursor + m.nodeH / 2;
      edges.push(`M${spineX} ${mid}H${placed.nodeX}`);
      lastMid = mid;
      cursor += kid.h + m.siblingGap;
    }
    edges.push(`M${spineX} ${y + m.nodeH}V${lastMid}`);
    return { nodeX: x, cx: x + m.nodeW / 2 };
  }
  if (mm.rows.length > 1) {
    // Plusieurs rangées : le parent reste à gauche, un fil vertical dessert un bus horizontal par rangée.
    out.push({ node: mm.node, x, y, hasChildren, open: mm.open });
    const spineX = x + m.indent / 2;
    let top = y + m.nodeH + m.gapY;
    let lastBus = y + m.nodeH;
    for (const row of mm.rows) {
      const busY = top - m.gapY / 2;
      let cursorX = x + m.indent;
      const cs: number[] = [];
      for (const kid of row) { cs.push(place(kid, cursorX, top, m, out, edges).cx); cursorX += kid.w + m.gapX; }
      edges.push(`M${spineX} ${busY}H${cs[cs.length - 1] as number}`);
      for (const c of cs) edges.push(`M${c} ${busY}V${top}`);
      lastBus = busY;
      top += Math.max(...row.map((k) => k.h)) + m.gapY;
    }
    edges.push(`M${spineX} ${y + m.nodeH}V${lastBus}`);
    return { nodeX: x, cx: x + m.nodeW / 2 };
  }
  const total = mm.kids.reduce((s, k) => s + k.w, 0) + m.gapX * (mm.kids.length - 1);
  let cursor = x + (mm.w - total) / 2;
  const childY = y + m.nodeH + m.gapY;
  const centers: number[] = [];
  for (const kid of mm.kids) {
    centers.push(place(kid, cursor, childY, m, out, edges).cx);
    cursor += kid.w + m.gapX;
  }
  const first = centers[0] as number;
  const last = centers[centers.length - 1] as number;
  const nodeX = (first + last) / 2 - m.nodeW / 2;
  out.push({ node: mm.node, x: nodeX, y, hasChildren, open: mm.open });
  const cx = nodeX + m.nodeW / 2;
  const midY = y + m.nodeH + m.gapY / 2;
  edges.push(`M${cx} ${y + m.nodeH}V${midY}`);
  if (centers.length > 1) edges.push(`M${first} ${midY}H${last}`);
  for (const c of centers) edges.push(`M${c} ${midY}V${childY}`);
  return { nodeX, cx };
}

export function layoutChart(forest: readonly OrgNode[], collapsed: ReadonlySet<string>, forceOpen: boolean, variant: Variant, m: LayoutMetrics = METRICS): ChartLayout {
  const measured = forest.map((n) => measure(n, collapsed, forceOpen, variant, m));
  const nodes: PlacedNode[] = [];
  const edges: string[] = [];
  if (measured.length === 0) return { width: 0, height: 0, nodes, path: '', variant };
  // Racine principale (la plus grande) ; les racines sans descendants se rangent À CÔTÉ de sa boîte, dans la ligne libre, pas au bout.
  let main = 0;
  measured.forEach((mm, i) => { if (mm.w * mm.h > (measured[main] as Measured).w * (measured[main] as Measured).h) main = i; });
  const first = measured[main] as Measured;
  place(first, 0, 0, m, nodes, edges);
  let width = first.w;
  let height = first.h;
  const pending = measured.filter((mm, i) => i !== main && mm.kids.length === 0 && isLeaf(mm));
  const card = nodes.find((n) => n.node === first.node);
  if (first.kids.length > 0 && card && pending.length > 0) {
    for (let at = card.x + m.nodeW + m.gapX; pending.length > 0 && at + m.nodeW <= first.w; at += m.nodeW + m.gapX) {
      place(pending.shift() as Measured, at, 0, m, nodes, edges);
    }
    for (let at = card.x - m.gapX - m.nodeW; pending.length > 0 && at >= 0; at -= m.nodeW + m.gapX) {
      place(pending.shift() as Measured, at, 0, m, nodes, edges);
    }
  }
  let x = width + m.gapX * 2;
  for (const mm of measured) {
    if (mm === first || nodes.some((n) => n.node === mm.node)) continue;
    place(mm, x, 0, m, nodes, edges);
    x += mm.w + m.gapX * 2;
    height = Math.max(height, mm.h);
    width = x - m.gapX * 2;
  }
  return { width, height, nodes, path: edges.join(''), variant };
}

/** Échelle à laquelle l'ensemble tient dans la zone (jamais au-delà de 1). */
export const fitScale = (layout: Pick<ChartLayout, 'width' | 'height'>, viewport: { w: number; h: number }, m: LayoutMetrics = METRICS): number => {
  if (layout.width <= 0 || layout.height <= 0) return 1;
  return Math.min((viewport.w - m.pad * 2) / layout.width, (viewport.h - m.pad * 2) / layout.height, 1);
};

const maxDepth = (forest: readonly OrgNode[]): number => forest.reduce((d, n) => Math.max(d, 1 + maxDepth(n.children)), 0);

const CLASSIC: Variant = { hangFrom: Number.POSITIVE_INFINITY, leafStack: false, rowWidth: Number.POSITIVE_INFINITY };

/**
 * Variantes essayées, de la plus classique (tout étalé sur une ligne par niveau) à la plus compacte : on combine la profondeur
 * à partir de laquelle on suspend et la largeur de rangée au-delà de laquelle on passe à la ligne, calées sur la zone d'affichage.
 */
export function variantsFor(forest: readonly OrgNode[], viewport: { w: number; h: number }, m: LayoutMetrics = METRICS): Variant[] {
  const depth = maxDepth(forest);
  const widths = new Set<number>([Number.POSITIVE_INFINITY]);
  for (const k of [1, 0.8, 0.65, 0.5, 0.4, 0.3]) widths.add(Math.max(m.nodeW * 2, Math.round((viewport.w - m.pad * 2) / k)));
  const rowWidths = [...widths].sort((a, b) => b - a);
  const out: Variant[] = [CLASSIC];
  for (const rowWidth of rowWidths) for (let from = depth; from >= 1; from -= 1) out.push({ hangFrom: from, leafStack: true, rowWidth });
  return out;
}

/** Choix automatique : la disposition la plus grande à l'écran ; à 5 % près, on garde la plus classique. */
export function chooseLayout(forest: readonly OrgNode[], collapsed: ReadonlySet<string>, forceOpen: boolean, mode: LayoutMode, viewport: { w: number; h: number }): ChartLayout {
  if (mode === 'spread') return layoutChart(forest, collapsed, forceOpen, CLASSIC);
  if (mode === 'compact') return layoutChart(forest, collapsed, forceOpen, { hangFrom: 1, leafStack: true, rowWidth: Math.max(METRICS.nodeW * 2, viewport.w - METRICS.pad * 2) });
  const layouts = variantsFor(forest, viewport).map((v) => layoutChart(forest, collapsed, forceOpen, v));
  const scores = layouts.map((l) => fitScale(l, viewport));
  const best = Math.max(...scores);
  const index = scores.findIndex((sc) => sc >= best * 0.95);
  return layouts[Math.max(0, index)] as ChartLayout;
}
