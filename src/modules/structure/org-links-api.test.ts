import { describe, expect, it } from 'vitest';
import { groupsFrom, linksFrom, planSave, saveBody } from './org-links-api';
import type { OrgUnit } from './org-rules';

const unit = (id: string, active = true): OrgUnit => ({ id, code: id, name: id, parentId: null, active } as unknown as OrgUnit);
const empty = { links: [], groups: [] };

describe('rattachements (API)', () => {
  it('transforme les réponses du serveur', () => {
    expect(linksFrom([{ kind: 'family', key: 'laboratory', org_unit_id: 5 }, { kind: 'zone', key: 'x', org_unit_id: 1 }])).toEqual([{ id: 'family:laboratory', kind: 'family', key: 'laboratory', unitId: '5' }]);
    expect(groupsFrom([{ code: 'g1', name: 'Kiné', active: true, item_keys: ['10'] }])).toEqual([{ id: 'g1', name: 'Kiné', itemCodes: ['10'], active: true }]);
  });

  it('prépare le corps : nombres, null pour un retrait, groupes seulement s\'il y en a', () => {
    expect(saveBody([{ kind: 'family', key: 'pharmacy', unitId: '7' }, { kind: 'item', key: '9', unitId: null }], [])).toEqual({
      changes: [{ kind: 'family', key: 'pharmacy', org_unit_id: 7 }, { kind: 'item', key: '9', org_unit_id: null }],
    });
    expect(saveBody([], [{ id: 'g1', name: 'Kiné', itemCodes: ['1'], active: true }]).groups).toEqual([{ code: 'g1', name: 'Kiné', active: true, item_keys: ['1'] }]);
  });

  it('refuse une unité inconnue ou désactivée, un groupe inconnu, un nom en double', () => {
    const units = [unit('5'), unit('6', false)];
    expect(planSave(empty, units, [{ kind: 'family', key: 'pharmacy', unitId: '99' }]).problem).toBe('linkUnitUnknown');
    expect(planSave(empty, units, [{ kind: 'family', key: 'pharmacy', unitId: '6' }]).problem).toBe('linkUnitInactive');
    expect(planSave(empty, units, [{ kind: 'group', key: 'g9', unitId: '5' }]).problem).toBe('linkInvalid');
    expect(planSave(empty, units, [], [{ id: 'a', name: 'Kiné', itemCodes: [], active: true }, { id: 'b', name: 'KINE', itemCodes: [], active: true }]).problem).toBe('groupNameTaken');
  });

  it('ne garde que les vrais changements', () => {
    const saved = { links: linksFrom([{ kind: 'family', key: 'pharmacy', org_unit_id: 5 }]), groups: [] };
    const plan = planSave(saved, [unit('5'), unit('8')], [{ kind: 'family', key: 'pharmacy', unitId: '5' }, { kind: 'family', key: 'laboratory', unitId: '8' }, { kind: 'item', key: '3', unitId: null }]);
    expect(plan.problem).toBeNull();
    expect(plan.changes).toEqual([{ kind: 'family', key: 'laboratory', unitId: '8' }]);
  });
});
