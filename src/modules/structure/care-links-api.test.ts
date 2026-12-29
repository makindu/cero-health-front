import { describe, expect, it } from 'vitest';
import { changesBody, linkFrom } from './care-links-api';

describe('liens services → structure (API)', () => {
  it('transforme les identifiants numériques en texte', () => {
    expect(linkFrom({ care_unit_id: 4, org_unit_id: 12 })).toEqual({ id: '4', unitId: '12' });
  });
  it('envoie des nombres, et null pour un retrait', () => {
    expect(changesBody([{ careUnitId: '4', unitId: '12' }, { careUnitId: '5', unitId: null }])).toEqual({
      changes: [{ care_unit_id: 4, org_unit_id: 12 }, { care_unit_id: 5, org_unit_id: null }],
    });
  });
});
