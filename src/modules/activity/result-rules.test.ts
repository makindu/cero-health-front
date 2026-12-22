import { describe, expect, it } from 'vitest';
import type { RevenueResult } from '../structure/org-revenue';
import type { OrgUnit } from '../structure/org-rules';
import { resultTable, type ResultLabels } from './result-doc';
import { serviceResult } from './result-rules';

const unit = (id: string, name: string, parentId: string | null, order = 0): OrgUnit => ({ id, code: id.toUpperCase(), name, parentId, active: true, order });
const units = [unit('a', 'Réadaptation', null), unit('b', 'Kinésithérapie', 'a'), unit('c', 'Orthèses', 'a', 1), unit('d', 'Administration', null, 1)];
const money = (invoiced: number, collected: number) => ({ invoiced, collected });
const revenue: RevenueResult = {
  currencies: [{
    currency: 'USD', own: { b: money(1000, 800), c: money(500, 500), d: money(0, 0) }, total: {}, none: money(100, 100), grand: money(1600, 1400), basis: { snapshot: 0, live: 0, none: 0 },
  }],
};
const exp = (unitId: string | null, amountMinor: number, state: 'pending' | 'validated' | 'cancelled' = 'validated', doneOn = '2026-11-10') => ({ unitId, currency: 'USD', amountMinor, state, doneOn });

describe('résultat par service', () => {
  it('encaissé − dépenses validées, cumul vers le parent, non réparti, total général', () => {
    const r = serviceResult({ units, revenue, from: '2026-11-01', to: '2026-11-30', expenses: [exp('b', 300), exp('c', 100), exp(null, 50), exp('d', 20), exp('b', 999, 'pending'), exp('b', 888, 'cancelled'), exp('b', 777, 'validated', '2026-10-31')] });
    expect(r.pendingExpenses).toBe(1);
    const usd = r.currencies[0]!;
    const by = (id: string) => usd.rows.find((x) => x.unitId === id);
    expect(by('b')).toMatchObject({ invoiced: 1000, collected: 800, expenses: 300, net: 500, depth: 1 });
    expect(by('c')).toMatchObject({ collected: 500, expenses: 100, net: 400 });
    expect(by('a')).toMatchObject({ invoiced: 1500, collected: 1300, expenses: 400, net: 900, depth: 0 });
    expect(by('d')).toMatchObject({ expenses: 20, net: -20 });
    expect(usd.none).toMatchObject({ collected: 100, expenses: 50, net: 50 });
    expect(usd.grand).toMatchObject({ invoiced: 1600, collected: 1400, expenses: 470, net: 930 });
    expect(usd.rows.map((x) => x.unitId)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('une unité sans aucun mouvement n\'apparaît pas ; une dépense d\'une unité inconnue est « non réparti »', () => {
    const r = serviceResult({ units, revenue: { currencies: [] }, from: '2026-11-01', to: '2026-11-30', expenses: [exp('zzz', 70)] });
    const usd = r.currencies[0]!;
    expect(usd.rows).toEqual([]);
    expect(usd.none).toMatchObject({ expenses: 70, net: -70 });
    expect(usd.grand.net).toBe(-70);
    expect(serviceResult({ units, revenue: { currencies: [] }, from: '2026-11-01', to: '2026-11-30', expenses: [] }).currencies).toEqual([]);
  });

  it('tableau : unités indentées, non réparti puis TOTAL GÉNÉRAL', () => {
    const r = serviceResult({ units, revenue, from: '2026-11-01', to: '2026-11-30', expenses: [exp(null, 50)] });
    const labels: ResultLabels = { title: 't', period: 'p', generated: 'g', empty: 'e', none: 'Non réparti', grandTotal: 'TOTAL GÉNÉRAL', headers: ['s', 'a', 'b', 'c', 'd'], currency: (c) => c, money: (m) => String(m), pending: () => '', basis: '', signature: [] };
    const table = resultTable(r.currencies[0]!, labels);
    expect(table.rows.at(-1)?.[0]).toBe('TOTAL GÉNÉRAL');
    expect(table.rows.at(-2)?.[0]).toBe('Non réparti');
    expect(table.rows[1]?.[0]).toBe('\u00a0\u00a0\u00a0Kinésithérapie');
    expect(table.totalRows).toEqual([table.rows.length - 1]);
  });
});
