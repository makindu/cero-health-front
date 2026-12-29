import { describe, expect, it } from 'vitest';
import { emptyExpiry, expiryFrom } from './stores-watch-api';

describe('expiryFrom', () => {
  it('garde les comptes du serveur et nomme les lots sans libellé ni numéro', () => {
    const e = expiryFrom({
      expired: 2, today: 1, soon: 4,
      lots: [
        { stock_history_id: 9, deposit_id: 3, deposit_name: 'Pharmacie', service_id: 7, label: 'Amoxicilline', lot_number: 'B12', quantity: 10, expires_at: '2026-12-01', state: 'expired' },
        { stock_history_id: 11, deposit_id: 3, deposit_name: null, service_id: 8, label: null, lot_number: null, quantity: 2.5, expires_at: '2027-01-10', state: 'soon' },
      ],
    });
    expect([e.expired, e.today, e.soon]).toEqual([2, 1, 4]);
    expect(e.lots[0]).toMatchObject({ storeId: '3', storeName: 'Pharmacie', itemId: '7', label: 'Amoxicilline', lotNumber: 'B12', state: 'expired' });
    expect(e.lots[1]).toMatchObject({ storeName: '', label: '#8', lotNumber: '#11', quantity: 2.5 });
  });

  it('rien à signaler : zéros et liste vide', () => {
    expect(expiryFrom({ expired: 0, today: 0, soon: 0, lots: [] })).toEqual(emptyExpiry());
  });
});
