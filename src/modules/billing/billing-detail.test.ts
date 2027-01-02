import { describe, expect, it } from 'vitest';
import { linkFrom, stateOf } from './billing-api';

describe('nom de l\'acte dans la liste des factures', () => {
  it('reprend le nom fourni par le serveur pour un acte prescrit', () => {
    expect(linkFrom({ id: 1, source_type: 'act_order', detail: 'Massage d\'un segment', total_minor: 180 }).detail).toBe('Massage d\'un segment');
  });
  it('n\'invente rien quand le serveur n\'en donne pas', () => {
    expect(linkFrom({ id: 2, source_type: 'consultation', detail: null }).detail).toBeUndefined();
    expect(linkFrom({ id: 3, source_type: 'lab_order' }).detail).toBeUndefined();
  });
});

describe('état d\'une facture à 0', () => {
  const base = { status: 'active' as const, paidMinor: 0 };
  it('une facture sans reste à payer parce que tout est pris en charge n\'est pas « à encaisser »', () => {
    expect(stateOf({ ...base, totalMinor: 0, remainingMinor: 0 })).toBe('covered');
  });
  it('les autres états ne changent pas', () => {
    expect(stateOf({ ...base, totalMinor: 375, remainingMinor: 375 })).toBe('awaiting');
    expect(stateOf({ ...base, totalMinor: 375, remainingMinor: 100, paidMinor: 275 })).toBe('partial');
    expect(stateOf({ ...base, totalMinor: 375, remainingMinor: 0, paidMinor: 375 })).toBe('paid');
    expect(stateOf({ status: 'cancelled', totalMinor: 0, paidMinor: 0, remainingMinor: 0 })).toBe('cancelled');
  });
});
