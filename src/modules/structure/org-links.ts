/**
 * Rattachements de HEALTH aux unités de la structure. L'ARBRE appartient à l'entreprise (CERO ID CORE) ; le RATTACHEMENT appartient à
 * l'application : HEALTH décide quelle famille de prestations ou quelle prestation va dans quelle unité, Uzisha ou Accounting feront
 * autrement sur le même arbre. Les rattachements pointent vers l'IDENTIFIANT de l'unité (jamais son nom ni son code).
 * Règles pures : aucune dépendance au stockage ni à l'interface.
 */
export type LinkKind = 'family' | 'group' | 'item';

/**
 * Groupe de prestations libre, propre à l'établissement (ex. « Kinésithérapie ») : il regroupe des prestations du catalogue, de n'importe quelle
 * famille, pour les rattacher ensemble. Une prestation appartient à UN seul groupe. Un groupe désactivé est ignoré (les lignes déjà facturées
 * gardent l'unité enregistrée à la facturation).
 */
export interface OrgGroup { id: string; name: string; itemCodes: string[]; active: boolean }

/** `unitId: null` = rattachement retiré (on désactive plutôt que d'effacer : l'historique reste lisible). */
export interface OrgLink { id: string; kind: LinkKind; key: string; unitId: string | null }
export interface LinkTarget { itemCode: string; category: string }
export interface LinkChange { kind: LinkKind; key: string; unitId: string | null }

export const linkId = (kind: LinkKind, key: string): string => `${kind}:${key}`;

/** Résolveur : exception par prestation, puis groupe, puis famille. Aucun rattachement = `undefined` (« non réparti »). */
export function unitResolver(links: readonly OrgLink[], groups: readonly OrgGroup[] = []): (target: LinkTarget) => string | undefined {
  const items = new Map<string, string>();
  const families = new Map<string, string>();
  const groupUnit = new Map<string, string>();
  for (const l of links) {
    if (l.unitId === null) continue;
    (l.kind === 'item' ? items : l.kind === 'group' ? groupUnit : families).set(l.key, l.unitId);
  }
  const byItem = new Map<string, string>();
  for (const g of groups) {
    const unit = g.active ? groupUnit.get(g.id) : undefined;
    if (unit) for (const code of g.itemCodes) byItem.set(code, unit);
  }
  return (target) => items.get(target.itemCode) ?? byItem.get(target.itemCode) ?? families.get(target.category);
}

/** Familles à proposer : les 8 de base (dans l'ordre) puis toute autre catégorie réellement présente dans le catalogue. */
export function allFamilies(base: readonly string[], catalogCategories: readonly string[]): string[] {
  const extra = [...new Set(catalogCategories.filter((c) => c !== '' && !base.includes(c)))].sort();
  return [...base, ...extra];
}

export type GroupProblem = 'groupName' | 'groupNameTaken' | 'groupItemTwice';
/** Contrôle d'un jeu de groupes : noms non vides et distincts, une prestation dans un seul groupe actif. */
export function validateGroups(groups: readonly OrgGroup[]): GroupProblem | null {
  const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const names = new Set<string>();
  const codes = new Set<string>();
  for (const g of groups) {
    const name = fold(g.name);
    if (name === '' || g.name.trim().length > 60) return 'groupName';
    if (g.active) {
      if (names.has(name)) return 'groupNameTaken';
      names.add(name);
      for (const c of g.itemCodes) { if (codes.has(c)) return 'groupItemTwice'; codes.add(c); }
    }
  }
  return null;
}

/** Familles sans rattachement (pour l'alerte). */
export const unlinkedFamilies = (links: readonly OrgLink[], families: readonly string[]): string[] => {
  const linked = new Set(links.filter((l) => l.kind === 'family' && l.unitId !== null).map((l) => l.key));
  return families.filter((f) => !linked.has(f));
};

/** Différences entre l'état enregistré et le brouillon (une seule liste, appliquée d'un bloc). */
export function diffLinks(saved: readonly OrgLink[], draft: readonly LinkChange[]): LinkChange[] {
  const before = new Map(saved.map((l) => [l.id, l.unitId]));
  const out: LinkChange[] = [];
  const seen = new Set<string>();
  for (const d of draft) {
    const id = linkId(d.kind, d.key);
    seen.add(id);
    if ((before.get(id) ?? null) !== d.unitId) out.push(d);
  }
  for (const l of saved) if (!seen.has(l.id) && l.unitId !== null) out.push({ kind: l.kind, key: l.key, unitId: null });
  return out;
}
