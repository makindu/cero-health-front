import { describe, expect, it } from 'vitest';
import { consumeBody, consumptionFrom, purchaseBody, purchaseFrom } from './stock-ops-api';

describe('stock-ops-api', () => {
  it('achat : corps envoyé sans les champs vides', () => {
    expect(purchaseBody({ depositId: '2', supplierId: '', lotNumber: ' L-9 ', reference: '', note: '', lines: [{ itemId: '7', quantity: 10, unitCostMinor: 350, expiresAt: '' }, { itemId: '8', quantity: 1, unitCostMinor: undefined, expiresAt: '2027-05-01' }] }))
      .toEqual({ deposit_id: 2, lot_number: 'L-9', lines: [{ catalog_item_id: 7, quantity: 10, unit_cost_minor: 350 }, { catalog_item_id: 8, quantity: 1, expires_at: '2027-05-01' }] });
  });
  it('achat : lecture d\'une réponse avec lignes', () => {
    const p = purchaseFrom({ id: 1, number: 'AC-2026-000001', deposit_id: 2, deposit_name: 'Pharmacie', supplier_name: null, total_minor: 3500, currency: 'USD', received_on: '2026-12-23', lines: [{ catalog_item_id: 7, label: 'Paracétamol', unit: 'comprimé', quantity: 10, unit_cost_minor: 350, total_minor: 3500, expires_at: null }] });
    expect(p).toMatchObject({ id: '1', supplierName: '', totalMinor: 3500, lines: [{ itemId: '7', unitCostMinor: 350, expiresAt: '' }] });
  });
  it('consommation : bénéficiaire selon le motif, valeur inconnue = null', () => {
    expect(consumeBody({ depositId: '2', itemId: '7', quantity: 3, motifId: '5', staffId: '9' })).toEqual({ deposit_id: 2, catalog_item_id: 7, quantity: 3, motif_id: 5, staff_id: 9 });
    expect(consumptionFrom({ id: 4, day: '2026-12-23', item_label: 'Gants', unit: 'paire', quantity: 2, value_minor: null, staff_name: 'Alice', motif_name: 'Personnel', kind: 'staff' }))
      .toMatchObject({ valueMinor: null, beneficiary: 'Alice', itemLabel: 'Gants' });
  });
});
