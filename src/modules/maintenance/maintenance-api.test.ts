import { describe, expect, it } from 'vitest';
import { recordFrom, typeFrom } from './maintenance-api';

describe('maintenance-api : correspondances', () => {
  it('les types d\'origine gardent leur clé d\'interface, les autres leur identifiant', () => {
    expect(typeFrom({ id: 1, code: 'corrective', name: 'Corrective', is_builtin: true, is_active: true })).toEqual({ id: 'corrective', name: 'Corrective', active: true, builtin: true });
    expect(typeFrom({ id: 9, code: 'mt_ab12cd34', name: 'Toiture', is_builtin: false, is_active: true })).toEqual({ id: '9', name: 'Toiture', active: true });
  });

  it('une intervention de l\'API devient un enregistrement de l\'interface', () => {
    const r = recordFrom({
      id: 4, number: 'MT-2026-000004', day: '2026-12-20', department_id: 12, unit_name: 'Pharmacie', place: '', equipment: 'Climatiseur', type_id: 9, type_name: 'Toiture',
      intervention: 'Réparation', technician: 'Paul', is_external: true, created_by: 7, cancelled: { at: '2026-12-21T08:00:00+00:00', by: 7, reason: 'Doublon' },
      created_at: '2026-12-20T08:00:00+00:00', updated_at: '2026-12-20T08:00:00+00:00',
    });
    expect(r).toMatchObject({ id: '4', unitId: '12', unitName: 'Pharmacie', external: true, kindName: 'Toiture', cancelled: { reason: 'Doublon' } });
    expect(r.updated).toBeUndefined();
  });
});
