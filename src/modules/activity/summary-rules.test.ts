import { describe, expect, it } from 'vitest';
import { maintenanceSummary, monthSummary } from './summary-rules';

const at = (day: string): string => new Date(`${day}T12:00:00`).toISOString();
const base = { from: '2026-11-01', to: '2026-11-30' };
const exp = (category: string, amountMinor: number, state: 'pending' | 'validated' | 'cancelled' = 'validated', doneOn = '2026-11-10', currency = 'USD') => ({ category, currency, amountMinor, state, doneOn });

describe('synthèse du mois', () => {
  it('dépenses validées du mois par catégorie, la plus lourde d\'abord', () => {
    const s = monthSummary({ ...base, supplies: [], consumptions: [], expenses: [exp('Loyer', 500), exp('Fournitures', 900), exp('Loyer', 100), exp('Loyer', 70, 'pending'), exp('Loyer', 60, 'cancelled'), exp('Loyer', 40, 'validated', '2026-10-31'), exp('Taxes', 5, 'validated', '2026-11-02', 'CDF')] });
    expect(s.expensesByCategory).toEqual([
      { currency: 'CDF', rows: [{ category: 'Taxes', amountMinor: 5 }], total: 5 },
      { currency: 'USD', rows: [{ category: 'Fournitures', amountMinor: 900 }, { category: 'Loyer', amountMinor: 600 }], total: 1500 },
    ]);
  });

  it('approvisionnements : demandes faites, réceptionnées avec montant, refusées, annulées — dans le mois seulement', () => {
    const s = monthSummary({ ...base, expenses: [], consumptions: [], supplies: [
      { created: { at: at('2026-11-03') }, received: { at: at('2026-11-20'), amount: 1000 } },
      { created: { at: at('2026-10-30') }, received: { at: at('2026-11-02'), amount: 250 } },
      { created: { at: at('2026-11-05') }, closed: { at: at('2026-11-06'), stage: 'rejected' } },
      { created: { at: at('2026-11-07') }, closed: { at: at('2026-12-01'), stage: 'cancelled' } },
      { created: { at: at('2026-11-08') }, closed: { at: at('2026-11-09'), stage: 'cancelled' } },
    ] });
    expect(s.supply).toEqual({ created: 4, received: 2, receivedAmount: 1250, rejected: 1, cancelled: 1 });
  });

  it('consommation interne : par motif, valeur connue, sorties sans prix comptées à part', () => {
    const s = monthSummary({ ...base, expenses: [], supplies: [], consumptions: [
      { day: '2026-11-02', motifName: 'Don', value: 300 }, { day: '2026-11-03', motifName: 'Don' }, { day: '2026-11-04', motifName: 'Personnel', value: 800 }, { day: '2026-12-01', motifName: 'Don', value: 9 },
    ] });
    expect(s.consumption).toEqual({ count: 3, value: 1100, withoutPrice: 1, byMotif: [{ motif: 'Personnel', count: 1, value: 800 }, { motif: 'Don', count: 2, value: 300 }] });
  });

  it('maintenance : interventions valides du mois, par type et par service, annulées exclues', () => {
    const r = (day: string, unitName: string, kind: string, cancelled?: boolean) => ({ day, unitName, kind, kindName: kind === 'type-x' ? 'Désinfection' : kind, ...(cancelled ? { cancelled: { reason: 'x' } } : {}) });
    const s = maintenanceSummary([r('2026-11-02', 'Kiné', 'corrective'), r('2026-11-09', 'Kiné', 'preventive'), r('2026-11-10', 'Pharmacie', 'type-x'), r('2026-11-11', 'Kiné', 'corrective', true), r('2026-12-01', 'Kiné', 'corrective')], base.from, base.to);
    expect(s).toEqual({ total: 3, byKind: [{ kind: 'corrective', name: 'corrective', count: 1 }, { kind: 'type-x', name: 'Désinfection', count: 1 }, { kind: 'preventive', name: 'preventive', count: 1 }], byUnit: [{ unit: 'Kiné', count: 2 }, { unit: 'Pharmacie', count: 1 }] });
  });
});
