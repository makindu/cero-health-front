import { describe, expect, it } from 'vitest';
import type { Due } from '../insurance/insurance-api';
import { insurersFrom, todayBounds, todayFrom, unpaidFrom } from './finance-watch-api';

const day = (iso: string): string => iso.slice(0, 10);

describe('unpaidFrom', () => {
  it('garde les factures à solde positif, les plus anciennes d\'abord, sans mélanger les devises', () => {
    const w = unpaidFrom([
      { id: 1, status: 'active', currency: 'USD', remaining_minor: 5000, patient_name: 'Amani', created_at: '2026-12-20T08:00:00Z' },
      { id: 2, status: 'active', currency: 'CDF', remaining_minor: 100000, patient_name: 'Kito', created_at: '2026-12-10T08:00:00Z' },
      { id: 3, status: 'active', currency: 'USD', remaining_minor: 0, patient_name: 'Zuri', created_at: '2026-12-01T08:00:00Z' },
      { id: 4, status: 'cancelled', currency: 'USD', remaining_minor: 900, patient_name: 'Neema', created_at: '2026-12-01T08:00:00Z' },
    ], '2026-12-23', day);
    expect(w.count).toBe(2);
    expect(w.total).toEqual({ USD: 5000, CDF: 100000 });
    expect(w.oldest.map((r) => [r.invoiceId, r.days])).toEqual([['2', 13], ['1', 3]]);
    expect(w.oldest[0]!.number).toBe('#2');
  });

  it('retombe sur le numéro du patient quand le nom est absent', () => {
    const w = unpaidFrom([{ id: 7, status: 'active', currency: 'USD', remaining_minor: 100, patient_id: 12, created_at: '2026-12-23T08:00:00Z' }], '2026-12-23', day);
    expect(w.oldest[0]!.patientName).toBe('#12');
    expect(w.oldest[0]!.days).toBe(0);
  });
});

const due = (o: Partial<Due>): Due => ({ id: '1', linkId: '1', patientId: '1', patientName: '', fileNumber: '', currency: 'USD', amountMinor: 1000, settledMinor: 0, rejectedMinor: 0, outstandingMinor: 1000, status: 'open', createdAt: '', ...o });

describe('insurersFrom', () => {
  it('additionne les créances ouvertes par organisme et par devise, ignore les soldées', () => {
    const w = insurersFrom([
      { org: { id: '1', name: 'MUTUELLE A' }, dues: [due({ id: '1', linkId: '10', outstandingMinor: 4000 }), due({ id: '2', linkId: '11', outstandingMinor: 1000, status: 'partial' }), due({ id: '3', linkId: '12', outstandingMinor: 0, status: 'settled' })] },
      { org: { id: '2', name: 'ASSUREUR B' }, dues: [due({ id: '4', linkId: '13', currency: 'CDF', outstandingMinor: 90000 })] },
    ]);
    expect(w.total).toEqual({ USD: 5000, CDF: 90000 });
    expect(w.rows.map((r) => [r.name, r.currency, r.outstanding, r.invoices])).toEqual([['ASSUREUR B', 'CDF', 90000, 1], ['MUTUELLE A', 'USD', 5000, 2]]);
  });
});

describe('todayFrom', () => {
  it('lit les totaux par devise et par mode, et traduit « mobile_money »', () => {
    const w = todayFrom({ count: 3, currencies: [{ currency: 'USD', by_method: { cash: 7000, mobile_money: 2500, card: 0, transfer: 0 }, total_minor: 9500 }] });
    expect(w.count).toBe(3);
    expect(w.total).toEqual({ USD: 9500 });
    expect(w.received).toEqual([{ method: 'cash', currency: 'USD', amount: 7000 }, { method: 'mobileMoney', currency: 'USD', amount: 2500 }]);
  });

  it('ne fabrique rien sans encaissement', () => {
    expect(todayFrom({ count: 0, currencies: [] })).toEqual({ count: 0, total: {}, received: [], refunds: {} });
  });
});

describe('todayBounds', () => {
  it('couvre exactement un jour civil local', () => {
    const b = todayBounds(new Date(2026, 11, 23, 15, 30));
    expect(new Date(b.to).getTime() - new Date(b.from).getTime()).toBeLessThanOrEqual(25 * 3_600_000);
    expect(new Date(b.from).getTime()).toBeLessThan(new Date(2026, 11, 23, 15, 30).getTime());
    expect(new Date(b.to).getTime()).toBeGreaterThan(new Date(2026, 11, 23, 15, 30).getTime());
  });
});
