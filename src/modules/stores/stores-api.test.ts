import { describe, expect, it } from 'vitest';
import { motifFrom, supplierFrom } from './stores-api';

describe('stores-api : correspondances', () => {
  it('fournisseur : identifiant texte, champs vides omis', () => {
    expect(supplierFrom({ id: 3, name: 'Pharmakina', phone: '', note: null, active: true })).toEqual({ id: '3', name: 'Pharmakina', active: true });
  });
  it('motif : plafond en unités mineures et période', () => {
    expect(motifFrom({ id: 5, name: 'Personnel', kind: 'staff', active: true, ceiling: { amount_minor: 2500, period: 'week' } }))
      .toEqual({ id: '5', name: 'Personnel', kind: 'staff', active: true, ceiling: { amount: 2500, period: 'week' } });
    expect(motifFrom({ id: 1, name: 'Soin', kind: 'patient', active: false, ceiling: null })).toEqual({ id: '1', name: 'Soin', kind: 'patient', active: false });
  });
});
