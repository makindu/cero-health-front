import { describe, expect, it } from 'vitest';
import { renameServices, serviceNames, suggestLinks, validateCareLinks, type CareUnitLite, type OrgUnitLite } from './care-links';

const care: CareUnitLite[] = [
  { id: 'c1', name: 'Médecine générale', code: 'MG' },
  { id: 'c2', name: 'Pédiatrie', code: 'PED' },
  { id: 'c3', name: 'Urgences', code: 'URG' },
];
const org: OrgUnitLite[] = [
  { id: 'o1', name: 'Médecine Générale', code: 'MGEN', active: true },
  { id: 'o2', name: 'Pediatrie', code: 'PED', active: true },
  { id: 'o3', name: 'Urgences', code: 'U1', active: false },
];

describe('rapprochement services de soins ↔ structure', () => {
  it('propose par code d’abord, puis par nom sans accent ni casse, jamais vers une unité inactive', () => {
    const s = suggestLinks(care, org, []);
    expect(s).toEqual([{ careUnitId: 'c1', unitId: 'o1', reason: 'name' }, { careUnitId: 'c2', unitId: 'o2', reason: 'code' }]);
  });

  it('ne propose rien quand la correspondance est ambiguë ou déjà prise', () => {
    const twin: OrgUnitLite[] = [...org, { id: 'o4', name: 'Pédiatrie', code: 'X', active: true }];
    expect(suggestLinks([care[1]!], [{ id: 'o5', name: 'Pédiatrie', code: 'Y', active: true }, { id: 'o4', name: 'Pédiatrie', code: 'X', active: true }], [])).toEqual([]);
    expect(suggestLinks(care, twin, [{ id: 'c9', unitId: 'o1' }]).some((x) => x.unitId === 'o1')).toBe(false);
  });

  it('un service déjà rattaché n’est jamais reproposé', () => {
    expect(suggestLinks(care, org, [{ id: 'c1', unitId: 'o1' }]).map((x) => x.careUnitId)).toEqual(['c2']);
  });

  it('valide : unité inconnue, inactive, ou prise par un autre service', () => {
    expect(validateCareLinks([{ careUnitId: 'c1', unitId: 'zz' }], care, org, [])).toBe('unitUnknown');
    expect(validateCareLinks([{ careUnitId: 'c3', unitId: 'o3' }], care, org, [])).toBe('unitInactive');
    expect(validateCareLinks([{ careUnitId: 'c2', unitId: 'o1' }], care, org, [{ id: 'c1', unitId: 'o1' }])).toBe('unitTaken');
    expect(validateCareLinks([{ careUnitId: 'c1', unitId: null }, { careUnitId: 'c2', unitId: 'o1' }], care, org, [{ id: 'c1', unitId: 'o1' }])).toBeNull();
  });

  it('les mouvements prennent le nom de l’unité de structure ; un service sans lien garde sa clé', () => {
    const names = serviceNames([{ id: 'c1', key: 'generalMedicine' }, { id: 'c2', key: 'pediatrics' }], [{ id: 'c1', unitId: 'o1' }], org);
    expect(renameServices([{ service: 'generalMedicine' }, { service: 'pediatrics' }], names)).toEqual([{ service: 'Médecine Générale' }, { service: 'pediatrics' }]);
  });
});
