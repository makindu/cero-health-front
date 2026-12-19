import { describe, expect, it } from 'vitest';
import { MAX_DEPTH, projectImport, subtreeHeight, suggestCode, treeRows, validateUnit, type OrgUnit } from './org-rules';
import { planOrgImport } from './org-sheet';
import { flattenTemplate, ORG_TEMPLATES } from './org-templates';

const u = (id: string, code: string, parentId: string | null, extra: Partial<OrgUnit> = {}): OrgUnit => ({ id, code, name: `Unité ${code}`, parentId, active: true, order: 1, ...extra });
const tree = [u('1', 'DIR', null), u('2', 'DMS', '1'), u('3', 'NUR', '2'), u('4', 'CAI', '1', { name: 'Caisse', order: 2 })];

describe('validateUnit', () => {
  it('accepte une unité valide et refuse les cas invalides', () => {
    expect(validateUnit(tree, { code: 'KIN', name: 'Kiné', parentId: '2' })).toBeNull();
    expect(validateUnit(tree, { code: 'KIN', name: '  ', parentId: '2' })).toBe('nameRequired');
    expect(validateUnit(tree, { code: 'a b', name: 'X', parentId: null })).toBe('codeInvalid');
    expect(validateUnit(tree, { code: 'dms', name: 'X', parentId: null })).toBe('codeTaken');
    expect(validateUnit(tree, { id: '2', code: 'DMS', name: 'Dép', parentId: '2' })).toBe('cycle');
    expect(validateUnit(tree, { id: '2', code: 'DMS', name: 'Dép', parentId: '3' })).toBe('cycle');
    expect(validateUnit(tree, { code: 'Z', name: 'X', parentId: 'nope' })).toBe('parentNotFound');
  });
  it('refuse un parent désactivé et une profondeur excessive', () => {
    const inactive = [...tree, u('9', 'OLD', '1', { active: false })];
    expect(validateUnit(inactive, { code: 'N', name: 'X', parentId: '9' })).toBe('parentInactive');
    let deep: OrgUnit[] = [u('d0', 'D0', null)];
    for (let i = 1; i < MAX_DEPTH; i += 1) deep = [...deep, u(`d${i}`, `D${i}`, `d${i - 1}`)];
    expect(validateUnit(deep, { code: 'TOO', name: 'X', parentId: `d${MAX_DEPTH - 1}` })).toBe('tooDeep');
    expect(subtreeHeight(deep, 'd0')).toBe(MAX_DEPTH - 1);
  });
  it('permet de déplacer une unité avec ses enfants si la profondeur le permet', () => {
    expect(validateUnit(tree, { id: '3', code: 'NUR', name: 'Nursing', parentId: '4' })).toBeNull();
  });
});

describe('treeRows', () => {
  it('ordonne parents avant enfants et filtre en gardant les ancêtres', () => {
    expect(treeRows(tree).map((r) => [r.unit.code, r.depth])).toEqual([['DIR', 0], ['DMS', 1], ['NUR', 2], ['CAI', 1]]);
    const f = treeRows(tree, 'nur');
    expect(f.map((r) => r.unit.code)).toEqual(['DIR', 'DMS', 'NUR']);
    expect(f.map((r) => r.match)).toEqual([false, false, true]);
    expect(treeRows(tree, 'CAISSE').map((r) => r.unit.code)).toEqual(['DIR', 'CAI']);
  });
  it("la recherche d'une unité garde toute sa descendance, sans la marquer comme trouvée", () => {
    const f = treeRows(tree, 'dms');
    expect(f.map((r) => r.unit.code)).toEqual(['DIR', 'DMS', 'NUR']);
    expect(f.map((r) => r.match)).toEqual([false, true, false]);
  });
});

describe('suggestCode', () => {
  it('propose un code unique préfixé du parent', () => {
    expect(suggestCode(tree, 'Kinésithérapie', '2')).toBe('DMS-KINESITHERAP');
    expect(suggestCode(tree, 'Direction', null)).toBe('DIRECTION');
    expect(suggestCode([...tree, u('5', 'DMS-KINESITHERAP', '2')], 'Kinésithérapie', '2')).toBe('DMS-KINESITHERAP-2');
  });
});

describe('modèles', () => {
  it.each(ORG_TEMPLATES.map((t) => t.id))('le modèle %s est valide dans les deux langues', (id) => {
    const template = ORG_TEMPLATES.find((t) => t.id === id)!;
    for (const lang of ['fr', 'en', 'sw']) {
      const flat = flattenTemplate(template, lang);
      const units: OrgUnit[] = [];
      for (const f of flat) {
        const parent = f.parentCode ? units.find((x) => x.code === f.parentCode) : undefined;
        expect(validateUnit(units, { code: f.code, name: f.name, parentId: parent?.id ?? null })).toBeNull();
        units.push({ id: f.code, code: f.code, name: f.name, parentId: parent?.id ?? null, active: true, order: units.length + 1 });
      }
      expect(Math.max(...units.map((x) => treeRows(units).find((r) => r.unit.id === x.id)!.depth)) + 1).toBeLessThanOrEqual(template.levels.fr.length);
    }
  });
});

describe('planOrgImport', () => {
  const head = ['Code', 'Nom', 'Parent', 'Responsable'];
  it('crée, modifie et laisse inchangé', () => {
    const plan = planOrgImport([head, ['DIR', 'Unité DIR', '', ''], ['DMS', 'Département', 'DIR', 'dr alpha'], ['NEW', 'Nouveau', 'DMS', '']], tree, [{ id: 'S1', name: 'Dr Alpha' }]);
    expect(plan.errors).toEqual([]);
    expect(plan.rows.map((r) => [r.code, r.action])).toEqual([['DIR', 'unchanged'], ['DMS', 'update'], ['NEW', 'create']]);
  });
  it('signale parent inconnu, doublon, boucle et colonnes absentes', () => {
    expect(planOrgImport([['x', 'y'], ['a', 'b']], tree).fatal).toBe('missingColumns');
    expect(planOrgImport([head], tree).fatal).toBe('empty');
    const bad = planOrgImport([head, ['A', 'A', 'B', ''], ['B', 'B', 'A', ''], ['C', 'C', 'ZZZ', ''], ['C', 'C2', '', '']], []);
    const kinds = bad.errors.map((e) => e.problem);
    expect(kinds).toContain('cycle');
    expect(kinds).toContain('parentUnknown');
    expect(kinds).toContain('duplicateInFile');
  });
  it('refuse un responsable absent du personnel ou ambigu, sans jamais le créer', () => {
    const staff = [{ id: 'S1', name: 'Dr Alpha' }, { id: 'S2', name: 'Marie Dupont' }, { id: 'S3', name: 'marie dupont' }];
    const plan = planOrgImport([head, ['A', 'A', '', 'Inconnu'], ['B', 'B', '', 'Marie Dupont'], ['C', 'C', '', 'Dr Alpha']], [], staff);
    expect(plan.errors.map((e) => [e.row, e.problem])).toEqual([[2, 'headUnknown'], [3, 'headAmbiguous']]);
    expect(planOrgImport([head, ['A', 'A', '', 'Inconnu']], []).errors.map((e) => e.problem)).toEqual(['headUnknown']);
  });
  it("accepte un parent défini plus bas dans le fichier", () => {
    const plan = planOrgImport([head, ['B', 'Fils', 'A', ''], ['A', 'Père', '', '']], []);
    expect(plan.errors).toEqual([]);
  });
  it("projectImport n'écrit rien et garde les unités absentes du fichier", () => {
    let k = 0;
    const p = projectImport(tree, [{ row: 2, code: 'X', name: 'Xx', parentCode: 'CAI', head: '' }], () => `n${(k += 1)}`);
    expect(p.units).toHaveLength(tree.length + 1);
    expect(tree).toHaveLength(4);
  });
});
