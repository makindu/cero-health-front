import { describe, expect, it } from 'vitest';
import { closureFrom, countsFrom, movementReportFrom, resultReportFrom } from './activity-api';

describe('activity-api', () => {
  it('mouvements : toutes les clés de comptage, absentes = 0', () => {
    expect(countsFrom({ admissions: 2, deceased: '1' })).toEqual({ admissions: 2, discharges: 0, deceased: 1, referrals: 0, againstAdvice: 0, transfersIn: 0, transfersOut: 0, ambulatory: 0 });
    const r = movementReportFrom({ rows: [{ period: '2026-12-01', service: 'Pédiatrie', admissions: 3 }], totals: { admissions: 3 }, byService: [{ service: 'Pédiatrie', counts: { admissions: 3 } }] });
    expect(r.rows[0]).toMatchObject({ period: '2026-12-01', service: 'Pédiatrie', admissions: 3, ambulatory: 0 });
    expect(r.byService[0]?.counts.admissions).toBe(3);
  });
  it('résultat : une devise, une ligne, « non réparti » et total', () => {
    const r = resultReportFrom({ currencies: [{ currency: 'USD', rows: [{ unitId: 4, name: 'Pédiatrie', code: 'PED', depth: 0, invoiced: 1000, collected: 800, expenses: 200, net: 600 }], none: { invoiced: 50 }, grand: { invoiced: 1050, collected: 800, expenses: 200, net: 850 } }], pendingExpenses: 2 });
    expect(r.pendingExpenses).toBe(2);
    expect(r.currencies[0]?.rows[0]).toEqual({ unitId: '4', name: 'Pédiatrie', code: 'PED', depth: 0, invoiced: 1000, collected: 800, expenses: 200, net: 600 });
    expect(r.currencies[0]?.none).toEqual({ invoiced: 50, collected: 0, expenses: 0, net: 0 });
  });
  it('clôture : identifiants numériques en texte, parties conservées', () => {
    const c = closureFrom({ id: '2026-11', month: '2026-11', closedAt: '2026-12-02T08:00:00+00:00', closedBy: 'Alice', closedById: 7, schema: 2, note: 'RAS', sections: { keyFigures: { v: 1, data: [] }, futur: { v: 9, data: { a: 1 } } } });
    expect(c).toMatchObject({ month: '2026-11', closedById: '7', note: 'RAS', schema: 2 });
    expect(Object.keys(c?.sections ?? {})).toEqual(['keyFigures', 'futur']);
  });
});
