import { describe, expect, it } from 'vitest';
import { beneficiaryTotalsTable, consumptionTable, consumptionTotals, motifTotalsTable, type ConsumptionLabels } from './store-reports';
import { ceilingVerdict, periodStart, validateMotif, type Consumption, type ConsumptionMotif } from './store-rules';

const motif = (o: Partial<ConsumptionMotif> = {}): ConsumptionMotif => ({ id: 'm1', name: 'Personnel', kind: 'staff', active: true, ceiling: { amount: 1000, period: 'month' }, ...o });
const cons = (o: Partial<Consumption> & { id: string }): Consumption => ({ at: '2026-12-10T10:00:00', day: '2026-12-10', by: 'x', storeId: 'S', storeName: 'S', itemId: 'I', itemLabel: 'Gants', lotNumber: 'L', quantity: 1, unit: 'paire', motifId: 'm1', motifName: 'Personnel', kind: 'staff', ...o });

describe('motifs et plafonds', () => {
  it('valide le nom et le plafond', () => {
    const all = [motif()];
    expect(validateMotif(all, { name: ' ' })).toBe('motifNameRequired');
    expect(validateMotif(all, { name: ' personnel ' })).toBe('motifNameTaken');
    expect(validateMotif(all, { id: 'm1', name: 'Personnel' })).toBeNull();
    expect(validateMotif(all, { name: 'Autre', ceilingAmount: 0 })).toBe('ceilingInvalid');
    expect(validateMotif(all, { name: 'Autre', ceilingAmount: 1.5 })).toBe('ceilingInvalid');
    expect(validateMotif(all, { name: 'Autre', ceilingAmount: 500 })).toBeNull();
  });
  it('début de période : jour, lundi de la semaine, 1er du mois', () => {
    expect(periodStart('2026-12-22', 'day')).toBe('2026-12-22');
    expect(periodStart('2026-12-22', 'week')).toBe('2026-12-21');
    expect(periodStart('2026-12-27', 'week')).toBe('2026-12-21');
    expect(periodStart('2026-12-28', 'week')).toBe('2026-12-28');
    expect(periodStart('2026-12-22', 'month')).toBe('2026-12-01');
  });
  it('verdict : cumul de la période, par agent et par motif', () => {
    const h = [cons({ id: 'a', staffId: 's1', value: 600 }), cons({ id: 'b', staffId: 's2', value: 900 }), cons({ id: 'c', staffId: 's1', value: 300, day: '2026-11-30' }), cons({ id: 'd', staffId: 's1', value: 50, motifId: 'autre' })];
    expect(ceilingVerdict(motif(), h, 's1', '2026-12-22', 400)).toEqual({ state: 'ok', used: 600, remaining: 400 });
    expect(ceilingVerdict(motif(), h, 's1', '2026-12-22', 401).state).toBe('exceeded');
    expect(ceilingVerdict(motif(), h, 's1', '2026-12-22', undefined).state).toBe('needsCost');
    expect(ceilingVerdict(motif({ ceiling: undefined }), h, 's1', '2026-12-22', 99999).state).toBe('none');
    expect(ceilingVerdict(motif({ ceiling: { amount: 1000, period: 'day' } }), h, 's1', '2026-12-10', 500).used).toBe(600);
  });
});

const L: ConsumptionLabels = {
  money: (n) => `$${(n / 100).toFixed(2)}`, number: (n) => String(n), date: (d) => d, unknown: '—', title: 'Conso', period: 'p', generated: 'g', unitName: (id) => `Service ${id}`, withoutPrice: (n) => `${n} sans prix`, empty: 'vide', total: 'Total',
  headers: ['Date', 'Motif', 'Bénéficiaire', 'Article', 'Qté', 'Valeur'], motifTotals: 'Par motif', beneficiaryTotals: ['Par bénéficiaire', 'Sorties', 'Valeur'], signature: [],
};

describe('rapport de consommation interne', () => {
  const rows = [
    cons({ id: 'a', staffId: 's1', staffName: 'Alice', value: 600 }),
    cons({ id: 'b', staffId: 's1', staffName: 'Alice', quantity: 2, value: 400, at: '2026-12-11T10:00:00', day: '2026-12-11' }),
    cons({ id: 'c', motifId: 'm2', motifName: 'Soin', kind: 'patient', patientId: 'p1', patientName: 'Jean', at: '2026-12-12T10:00:00', day: '2026-12-12' }),
    cons({ id: 'd', motifId: 'm3', motifName: 'Usage du service', kind: 'service', unitId: 'u1', value: 100, at: '2026-12-13T10:00:00', day: '2026-12-13' }),
    cons({ id: 'e', motifId: 'm4', motifName: 'Autre', kind: 'other', value: 70, at: '2026-12-14T10:00:00', day: '2026-12-14' }),
  ];
  it('totaux par motif et par bénéficiaire ; une ligne sans prix est comptée à part', () => {
    expect(consumptionTotals(rows, 'motif', L.unitName).map((t) => [t.label, t.count, t.value, t.unknown])).toEqual([['Autre', 1, 70, 0], ['Personnel', 2, 1000, 0], ['Soin', 1, 0, 1], ['Usage du service', 1, 100, 0]]);
    expect(consumptionTotals(rows, 'beneficiary', L.unitName).map((t) => [t.label, t.value])).toEqual([['Alice', 1000], ['Jean', 0], ['Service u1', 100]]);
    expect(beneficiaryTotalsTable(rows, L).rows.find((r) => r[0] === 'Jean')![2]).toBe('$0.00 (1 sans prix)');
    expect(motifTotalsTable(rows, L).rows).toHaveLength(4);
  });
  it('détail dans l\'ordre du temps avec total final ; « — » quand le prix est inconnu', () => {
    const t = consumptionTable(rows, L);
    expect(t.rows).toHaveLength(6);
    expect(t.rows[0]).toEqual(['2026-12-10', 'Personnel', 'Alice', 'Gants', '1 paire', '$6.00']);
    expect(t.rows[2]![5]).toBe('—');
    expect(t.rows[4]![2]).toBe('—');
    expect(t.rows[5]).toEqual(['', '', '', 'Total', '', '$11.70 (1 sans prix)']);
    expect(t.totalRows).toEqual([5]);
  });
});
