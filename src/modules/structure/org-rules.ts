/**
 * Structure organisationnelle d'une entreprise : arbre libre (direction, départements, services, sous-unités…).
 * Les NIVEAUX n'ont pas de type figé : le libellé d'un niveau est celui de sa profondeur (« Direction », « Département »…),
 * chaque entreprise choisit ses propres noms. Règles pures (sans stockage), partagées par l'écran, le service local
 * et, plus tard, l'API de CERO ID CORE.
 */
export interface OrgUnit {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  /** Nom du responsable : copie du nom du membre du personnel rattaché (`headId`), pour l'affichage et la recherche. */
  head?: string;
  /** Identifiant du membre du personnel responsable. Jamais une saisie libre. */
  headId?: string;
  active: boolean;
  /** Rang parmi les unités de même parent (ordre d'import ou de modèle). */
  order: number;
}

export interface UnitDraft { id?: string; code: string; name: string; parentId: string | null; head?: string; headId?: string }

/** Membre du personnel proposé comme responsable (liste fermée : on ne crée jamais quelqu'un depuis la structure). */
export interface HeadCandidate { id: string; name: string; role?: string }

/** Profondeur maximale de l'arbre. Garde-fou technique (lisibilité, boucles), pas une règle métier : une seule constante à changer. */
export const MAX_DEPTH = 12;
export const MAX_UNITS = 2000;
export const MAX_NAME = 120;
export const MAX_LEVEL_LABEL = 60;
export const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;

export type UnitProblem =
  | 'nameRequired' | 'nameLength' | 'headLength' | 'codeInvalid' | 'codeTaken'
  | 'parentNotFound' | 'parentInactive' | 'cycle' | 'tooDeep' | 'tooMany';

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const sameCode = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export function depthOf(units: readonly OrgUnit[], id: string): number {
  const byId = new Map(units.map((u) => [u.id, u]));
  let depth = 0;
  let cursor = byId.get(id);
  const seen = new Set<string>();
  while (cursor?.parentId && byId.has(cursor.parentId) && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    cursor = byId.get(cursor.parentId);
    depth += 1;
  }
  return depth;
}

export function descendantIds(units: readonly OrgUnit[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const u of units) if (u.parentId === current && !out.has(u.id)) { out.add(u.id); stack.push(u.id); }
  }
  return out;
}

/** Hauteur du sous-arbre sous `id` (0 = feuille). */
export function subtreeHeight(units: readonly OrgUnit[], id: string): number {
  let best = 0;
  const walk = (current: string, d: number): void => {
    best = Math.max(best, d);
    if (d > MAX_DEPTH + 2) return;
    for (const u of units) if (u.parentId === current) walk(u.id, d + 1);
  };
  walk(id, 0);
  return best;
}

export function validateUnit(units: readonly OrgUnit[], draft: UnitDraft): UnitProblem | null {
  const name = draft.name.trim();
  const code = draft.code.trim();
  if (name === '') return 'nameRequired';
  if (name.length > MAX_NAME) return 'nameLength';
  if ((draft.head ?? '').trim().length > MAX_NAME) return 'headLength';
  if (!CODE_PATTERN.test(code)) return 'codeInvalid';
  if (units.some((u) => u.id !== draft.id && sameCode(u.code, code))) return 'codeTaken';
  if (!draft.id && units.length >= MAX_UNITS) return 'tooMany';
  const current = draft.id ? units.find((u) => u.id === draft.id) : undefined;
  if (draft.parentId !== null) {
    const parent = units.find((u) => u.id === draft.parentId);
    if (!parent) return 'parentNotFound';
    if (draft.id && (parent.id === draft.id || descendantIds(units, draft.id).has(parent.id))) return 'cycle';
    if (!parent.active && (!current || current.parentId !== draft.parentId)) return 'parentInactive';
    const below = draft.id ? subtreeHeight(units, draft.id) : 0;
    if (depthOf(units, parent.id) + 1 + below >= MAX_DEPTH) return 'tooDeep';
  } else if (draft.id && subtreeHeight(units, draft.id) >= MAX_DEPTH) {
    return 'tooDeep';
  }
  return null;
}

export interface TreeRow { unit: OrgUnit; depth: number; path: string[]; match: boolean }

const compareUnits = (a: OrgUnit, b: OrgUnit): number => a.order - b.order || a.name.localeCompare(b.name, 'fr');

/** Arbre aplati (parents avant enfants). Avec `query` : les unités qui correspondent, leurs ancêtres (contexte) ET toute leur descendance (pour voir leur organisation). */
export function treeRows(units: readonly OrgUnit[], query = ''): TreeRow[] {
  const ids = new Set(units.map((u) => u.id));
  const children = new Map<string | null, OrgUnit[]>();
  for (const u of units) {
    const key = u.parentId !== null && ids.has(u.parentId) ? u.parentId : null;
    children.set(key, [...(children.get(key) ?? []), u]);
  }
  const q = fold(query);
  const matches = new Set<string>();
  const descended = new Set<string>();
  if (q !== '') {
    const byId = new Map(units.map((u) => [u.id, u]));
    for (const u of units) {
      if (fold(`${u.name} ${u.code} ${u.head ?? ''}`).includes(q)) {
        let cursor: OrgUnit | undefined = u;
        const seen = new Set<string>();
        while (cursor && !seen.has(cursor.id)) { seen.add(cursor.id); matches.add(cursor.id); cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined; }
        const down = [u.id];
        while (down.length > 0) {
          const id = down.pop() as string;
          if (descended.has(id)) continue;
          descended.add(id);
          matches.add(id);
          for (const child of children.get(id) ?? []) down.push(child.id);
        }
      }
    }
  }
  const out: TreeRow[] = [];
  const walk = (parent: string | null, depth: number, path: string[], guard: Set<string>): void => {
    for (const u of [...(children.get(parent) ?? [])].sort(compareUnits)) {
      if (guard.has(u.id)) continue;
      const here = [...path, u.name];
      if (q === '' || matches.has(u.id)) out.push({ unit: u, depth, path: here, match: q === '' || fold(`${u.name} ${u.code} ${u.head ?? ''}`).includes(q) });
      walk(u.id, depth + 1, here, new Set([...guard, u.id]));
    }
  };
  walk(null, 0, [], new Set());
  return out;
}

export function pathNames(units: readonly OrgUnit[], id: string): string[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const out: string[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(id);
  while (cursor && !seen.has(cursor.id)) { seen.add(cursor.id); out.unshift(cursor.name); cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined; }
  return out;
}

/** Code proposé à partir du nom (préfixé du code du parent), unique dans l'arbre. */
export function suggestCode(units: readonly OrgUnit[], name: string, parentId: string | null): string {
  const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 12).replace(/-+$/g, '') || 'UNITE';
  const parent = parentId ? units.find((u) => u.id === parentId) : undefined;
  const base = (parent ? `${parent.code}-${slug}` : slug).slice(0, 26);
  let candidate = base;
  for (let n = 2; units.some((u) => sameCode(u.code, candidate)); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

/** Libellé d'un niveau : celui que l'entreprise a choisi pour cette profondeur ; sinon « undefined » (l'écran affiche « Niveau n »). */
export const levelLabel = (levels: readonly string[], depth: number): string | undefined => levels[depth];

export const DEFAULT_LEVELS: Record<'fr' | 'en' | 'sw', readonly string[]> = {
  fr: ['Direction', 'Département', 'Service', 'Sous-unité'],
  en: ['Management', 'Department', 'Service', 'Sub-unit'],
  sw: ['Uongozi', 'Idara', 'Huduma', 'Kitengo kidogo'],
};

/* ------------------------------------------------------------------ importation (tableau → unités) */

export interface ImportRow { row: number; code: string; name: string; parentCode: string; head: string }
export type ImportProblem =
  | 'codeMissing' | 'codeInvalid' | 'nameRequired' | 'nameLength' | 'headLength' | 'headUnknown' | 'headAmbiguous' | 'duplicateInFile'
  | 'parentUnknown' | 'parentSelf' | 'parentInactive' | 'cycle' | 'tooDeep' | 'tooMany';
export interface ImportError { row: number; problem: ImportProblem; value?: string }
export type ImportAction = 'create' | 'update' | 'unchanged';

export interface Projection { units: OrgUnit[]; actions: Map<string, ImportAction>; errors: ImportError[] }

/**
 * Projette le résultat d'un import sur l'arbre existant, SANS rien écrire : unités créées, modifiées, inchangées et erreurs de structure
 * (parent inconnu, boucle, profondeur, parent désactivé). Le service local refait exactement ce calcul avant d'écrire.
 */
export function projectImport(existing: readonly OrgUnit[], rows: readonly ImportRow[], newId: () => string, staff: readonly HeadCandidate[] = []): Projection {
  const errors: ImportError[] = [];
  const units: OrgUnit[] = existing.map((u) => ({ ...u }));
  const original = new Map(existing.map((u) => [u.id, u]));
  const byCode = new Map(units.map((u) => [u.code.toLowerCase(), u]));
  const rowOf = new Map<string, ImportRow>();
  const actions = new Map<string, ImportAction>();
  let order = units.reduce((m, u) => Math.max(m, u.order), 0);
  const fileUnits: { row: ImportRow; unit: OrgUnit; isNew: boolean }[] = [];

  for (const row of rows) {
    const key = row.code.trim().toLowerCase();
    let unit = byCode.get(key);
    const isNew = !unit;
    if (!unit) {
      order += 1;
      unit = { id: newId(), code: row.code.trim(), name: row.name.trim(), parentId: null, active: true, order };
      units.push(unit);
      byCode.set(key, unit);
    } else {
      if (row.name.trim() !== '') unit.name = row.name.trim();
    }
    if (row.head.trim() !== '') {
      const wanted = fold(row.head);
      const found = staff.filter((m) => fold(m.name) === wanted);
      if (found.length === 1) { unit.head = found[0]!.name; unit.headId = found[0]!.id; }
      else errors.push({ row: row.row, problem: found.length === 0 ? 'headUnknown' : 'headAmbiguous', value: row.head.trim() });
    }
    rowOf.set(unit.id, row);
    fileUnits.push({ row, unit, isNew });
  }
  if (units.length > MAX_UNITS) errors.push({ row: 0, problem: 'tooMany' });

  for (const { row, unit, isNew } of fileUnits) {
    const parentCode = row.parentCode.trim();
    if (parentCode === '') { unit.parentId = null; continue; }
    if (sameCode(parentCode, unit.code)) { errors.push({ row: row.row, problem: 'parentSelf', value: parentCode }); continue; }
    const parent = byCode.get(parentCode.toLowerCase());
    if (!parent) { errors.push({ row: row.row, problem: 'parentUnknown', value: parentCode }); continue; }
    const before = original.get(unit.id);
    if (!parent.active && (isNew || before?.parentId !== parent.id)) { errors.push({ row: row.row, problem: 'parentInactive', value: parentCode }); continue; }
    unit.parentId = parent.id;
  }

  const byId = new Map(units.map((u) => [u.id, u]));
  for (const { row, unit } of fileUnits) {
    const seen = new Set<string>();
    let cursor: OrgUnit | undefined = unit;
    let depth = 0;
    while (cursor?.parentId) {
      if (seen.has(cursor.id)) { errors.push({ row: row.row, problem: 'cycle', value: unit.code }); break; }
      seen.add(cursor.id);
      cursor = byId.get(cursor.parentId);
      depth += 1;
    }
    if (depth >= MAX_DEPTH) errors.push({ row: row.row, problem: 'tooDeep', value: unit.code });
  }

  for (const { row, unit, isNew } of fileUnits) {
    const before = original.get(unit.id);
    const changed = isNew || !before || before.name !== unit.name || (before.headId ?? '') !== (unit.headId ?? '') || before.parentId !== unit.parentId;
    actions.set(row.code.trim().toLowerCase(), isNew ? 'create' : changed ? 'update' : 'unchanged');
  }
  return { units, actions, errors };
}
