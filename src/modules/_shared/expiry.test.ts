import { describe, expect, it } from 'vitest';
import { daysUntil, earlierLots, expiryState } from './expiry';

describe('péremption des lots', () => {
  const today = '2026-12-21';
  it('compte les jours restants, y compris à travers les fins de mois et d’année', () => {
    expect(daysUntil('2026-12-21', today)).toBe(0);
    expect(daysUntil('2027-01-05', today)).toBe(15);
    expect(daysUntil('2026-12-20', today)).toBe(-1);
  });
  it('classe chaque lot : périmé, aujourd’hui, bientôt, correct, sans date', () => {
    expect(expiryState(null, today)).toBe('none');
    expect(expiryState('2026-12-20', today)).toBe('expired');
    expect(expiryState('2026-12-21', today)).toBe('today');
    expect(expiryState('2026-12-22', today)).toBe('soon');
    expect(expiryState('2027-03-21', today)).toBe('soon');
    expect(expiryState('2027-03-22', today)).toBe('ok');
    expect(expiryState('2030-01-01', today)).toBe('ok');
  });
});

describe('règle FEFO : lots à sortir avant', () => {
  const today = '2026-12-21';
  const lot = (id: string, expiresAt: string | null, quantity = 5, itemId = 'A') => ({ id, itemId, quantity, expiresAt });
  it('signale les lots utilisables qui périment plus tôt que le lot choisi', () => {
    const lots = [lot('a', '2027-06-01'), lot('b', '2027-01-01'), lot('c', '2027-09-01'), lot('d', null)];
    expect(earlierLots(lots, lots[0]!, today).map((l) => l.id)).toEqual(['b']);
    expect(earlierLots(lots, lots[3]!, today).map((l) => l.id)).toEqual(['b', 'a', 'c']);
    expect(earlierLots(lots, lots[1]!, today)).toEqual([]);
  });
  it('ignore les lots vides, périmés ou d’un autre article ; retirer un lot périmé n’est jamais signalé', () => {
    const lots = [lot('a', '2027-06-01'), lot('b', '2027-01-01', 0), lot('c', '2026-01-01'), lot('d', '2027-01-01', 5, 'B'), lot('e', '2026-12-21')];
    expect(earlierLots(lots, lots[0]!, today).map((l) => l.id)).toEqual(['e']);
    expect(earlierLots(lots, lots[2]!, today)).toEqual([]);
  });
});
