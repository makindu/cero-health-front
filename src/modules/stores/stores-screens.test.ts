import { describe, expect, it } from 'vitest';
import { countBody, inventoryFrom, lineGap } from './inventories-api';
import { mergeRights } from './store-rights';
import { receiveBody, rightsBody, rightsMemberFrom, transferBody, transferFrom } from './transfers-api';

describe('transferts (adaptateur API)', () => {
  it('lit un transfert du serveur, avec ses lots et sa réception', () => {
    const t = transferFrom({
      id: 7, number: 'TR-2026-000001', status: 'in_transit', from_deposit_id: 1, from_name: 'Centrale', to_deposit_id: 2, to_name: 'Maternité', created_at: '2026-12-24T08:00:00+00:00',
      lines: [{ catalog_item_id: 5, label: 'Gants', unit: 'pièce', requested: 50, sent: 50, received: null, lots: [{ stock_history_id: 9, quantity: 40, expiration_date: '2026-12-31', unit_cost: '1.20', batch_number: 'L1' }] }],
      validation: { at: '2026-12-24T09:00:00+00:00', by: 3, note: null }, closing: null, reception: null,
    });
    expect(t.status).toBe('in_transit');
    expect(t.lines[0]?.lots[0]).toEqual({ lotId: '9', quantity: 40, expiresAt: '2026-12-31', unitCost: '1.20', batch: 'L1' });
    expect(t.validation?.note).toBe('');
    expect(t.reception).toBeNull();
  });

  it('un statut inconnu retombe sur « en attente » et le corps de création ne contient que le nécessaire', () => {
    expect(transferFrom({ status: 'x' }).status).toBe('pending');
    expect(transferBody({ fromId: '1', toId: '2', note: ' ', lines: [{ itemId: '5', quantity: 3 }] })).toEqual({ from_deposit_id: 1, to_deposit_id: 2, lines: [{ catalog_item_id: 5, quantity: 3 }] });
  });

  it('le corps de réception n\'envoie le motif que lorsqu\'il existe', () => {
    expect(receiveBody([{ itemId: '5', quantity: 45, reason: ' Cartons abîmés ' }, { itemId: '6', quantity: 2, reason: '' }], '')).toEqual({
      lines: [{ catalog_item_id: 5, quantity: 45, reason: 'Cartons abîmés' }, { catalog_item_id: 6, quantity: 2 }],
    });
  });
});

describe('inventaires (adaptateur API)', () => {
  it('lit les lignes, dont les lots trouvés, et calcule l\'écart', () => {
    const i = inventoryFrom({ id: 3, number: 'INV-2026-000001', status: 'submitted', deposit_id: 1, deposit_name: 'Centrale', lines: [
      { id: 1, label: 'Gants', expected: 30, counted: 28, reason: 'Casse', found: false },
      { id: 2, label: 'Gants', expected: 0, counted: 3, reason: 'Armoire', found: true },
    ] });
    expect(i.lines.map((l) => lineGap(l.expected, l.counted))).toEqual([-2, 3]);
    expect(lineGap(10, null)).toBeNull();
  });

  it('une quantité vide reste non comptée dans le corps du comptage', () => {
    expect(countBody([{ lineId: '1', counted: '', reason: '' }, { lineId: '2', counted: '4', reason: ' x ' }], [{ itemId: '5', batch: '', expiresAt: '', counted: 3, reason: 'Armoire' }])).toEqual({
      counts: [{ line_id: 1, counted: null }, { line_id: 2, counted: 4, reason: 'x' }],
      added: [{ catalog_item_id: 5, counted: 3, reason: 'Armoire' }],
    });
  });
});

describe('droits par magasin', () => {
  it('lit les droits et ignore les codes inconnus', () => {
    const m = rightsMemberFrom({ user_id: 4, name: 'Aline', level: 'withdraw', rights: ['transfer', 'x'], base: ['issue'] });
    expect(m).toEqual({ userId: '4', name: 'Aline', level: 'withdraw', rights: ['transfer'], base: ['issue'] });
  });

  it('ajoute et retire un droit sans doublon, et prépare le corps d\'enregistrement', () => {
    expect(mergeRights(['transfer'], 'transfer', true)).toEqual(['transfer']);
    expect(mergeRights(['transfer', 'count'], 'transfer', false)).toEqual(['count']);
    expect(rightsBody([{ userId: '4', rights: ['count'] }])).toEqual({ members: [{ user_id: 4, rights: ['count'] }] });
  });
});
