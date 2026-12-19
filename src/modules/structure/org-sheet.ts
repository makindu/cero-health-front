import { CODE_PATTERN, MAX_NAME, MAX_UNITS, projectImport, type HeadCandidate, type ImportAction, type ImportError, type ImportRow, type OrgUnit } from './org-rules';

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const HEADERS: Record<'code' | 'name' | 'parent' | 'head', readonly string[]> = {
  code: ['code', 'identifiant'],
  name: ['nom', 'name', 'designation', 'libelle', 'unite', 'service', 'intitule'],
  parent: ['parent', 'code parent', 'parent code', 'rattache a', 'depend de'],
  head: ['responsable', 'chef', 'head', 'manager', 'directeur'],
};

export interface PlanRow extends ImportRow { action: ImportAction }
export interface OrgPlan { rows: PlanRow[]; errors: ImportError[]; fatal?: 'missingColumns' | 'empty' | 'tooMany' }

/** Lit un tableau (première ligne = en-têtes) : colonnes Code, Nom, Parent (code), Responsable. Tout est vérifié avant d'écrire. */
export function planOrgImport(table: readonly (readonly string[])[], existing: readonly OrgUnit[], staff: readonly HeadCandidate[] = []): OrgPlan {
  const header = (table[0] ?? []).map(fold);
  const col = (key: keyof typeof HEADERS): number => header.findIndex((h) => HEADERS[key].includes(h));
  const c = { code: col('code'), name: col('name'), parent: col('parent'), head: col('head') };
  if (c.code < 0 || c.name < 0) return { rows: [], errors: [], fatal: 'missingColumns' };
  const body = table.slice(1).map((cells, i) => ({ n: i + 2, cells })).filter((r) => r.cells.some((x) => (x ?? '').trim() !== ''));
  if (body.length === 0) return { rows: [], errors: [], fatal: 'empty' };
  if (body.length > MAX_UNITS) return { rows: [], errors: [], fatal: 'tooMany' };
  const cell = (cells: readonly string[], i: number): string => (i < 0 ? '' : (cells[i] ?? '').trim());

  const errors: ImportError[] = [];
  const rows: ImportRow[] = [];
  const seen = new Set<string>();
  const known = new Map(existing.map((u) => [u.code.toLowerCase(), u]));
  for (const { n, cells } of body) {
    const row: ImportRow = { row: n, code: cell(cells, c.code), name: cell(cells, c.name), parentCode: cell(cells, c.parent), head: cell(cells, c.head) };
    if (row.code === '') { errors.push({ row: n, problem: 'codeMissing' }); continue; }
    if (!CODE_PATTERN.test(row.code)) { errors.push({ row: n, problem: 'codeInvalid', value: row.code }); continue; }
    if (seen.has(row.code.toLowerCase())) { errors.push({ row: n, problem: 'duplicateInFile', value: row.code }); continue; }
    seen.add(row.code.toLowerCase());
    if (row.name === '' && !known.has(row.code.toLowerCase())) errors.push({ row: n, problem: 'nameRequired', value: row.code });
    if (row.name.length > MAX_NAME) errors.push({ row: n, problem: 'nameLength', value: row.code });
    if (row.head.length > MAX_NAME) errors.push({ row: n, problem: 'headLength', value: row.code });
    rows.push(row);
  }
  let counter = 0;
  const projection = projectImport(existing, rows, () => `plan-${(counter += 1)}`, staff);
  errors.push(...projection.errors);
  return {
    rows: rows.map((r) => ({ ...r, action: projection.actions.get(r.code.toLowerCase()) ?? 'create' })),
    errors: errors.sort((a, b) => a.row - b.row),
  };
}

/** Lignes d'export (sans en-tête) : code, nom, code du parent, responsable, niveau, état. */
export function unitsToRows(units: readonly OrgUnit[], ordered: readonly { unit: OrgUnit; depth: number }[], levelOf: (depth: number) => string, activeLabel: string, inactiveLabel: string): string[][] {
  const code = new Map(units.map((u) => [u.id, u.code]));
  return ordered.map(({ unit, depth }) => [unit.code, unit.name, unit.parentId ? code.get(unit.parentId) ?? '' : '', unit.head ?? '', levelOf(depth), unit.active ? activeLabel : inactiveLabel]);
}
