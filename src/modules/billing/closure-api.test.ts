import { describe, expect, it } from 'vitest';
import { dayCurrencyFrom, recordFrom } from './closure-api';

describe('clôture de caisse API', () => {
  it('lit le détail par caisse d\'une devise', () => {
    const c = dayCurrencyFrom({
      currency: 'USD', entries_minor: 2500, cash_minor: 2500, expenses_minor: 400, expected_minor: 2100, by_method: { cash: 2500 },
      funds: [
        { fund_id: 11, label: 'Caisse du matin', entries_minor: 1500, cash_minor: 1500, expenses_minor: 0, expected_minor: 1500 },
        { fund_id: 12, label: 'Caisse de garde', entries_minor: 1000, cash_minor: 1000, expenses_minor: 400, expected_minor: 600 },
      ],
    });
    expect(c.funds).toEqual([
      { fundId: '11', label: 'Caisse du matin', entriesMinor: 1500, cashMinor: 1500, expensesMinor: 0, expectedMinor: 1500 },
      { fundId: '12', label: 'Caisse de garde', entriesMinor: 1000, cashMinor: 1000, expensesMinor: 400, expectedMinor: 600 },
    ]);
  });

  it('accepte une réponse sans détail (ancien serveur) et une caisse pas encore créée', () => {
    expect(dayCurrencyFrom({ currency: 'CDF', expected_minor: 5 }).funds).toEqual([]);
    expect(dayCurrencyFrom({ currency: 'CDF', funds: [{ fund_id: null, label: null, expected_minor: 5 }] }).funds[0]).toMatchObject({ fundId: '', label: '', expectedMinor: 5 });
  });

  it('lit les caisses d\'une clôture enregistrée', () => {
    const r = recordFrom({ id: 3, currency: 'USD', counted_minor: 2000, difference_minor: -100, funds: [{ fund_id: 12, label: 'Garde', expected_minor: 600, counted_minor: 500, difference_minor: -100 }] });
    expect(r.funds).toEqual([{ fundId: '12', label: 'Garde', expectedMinor: 600, countedMinor: 500, differenceMinor: -100 }]);
    expect(recordFrom({ id: 4 }).funds).toEqual([]);
  });
});
