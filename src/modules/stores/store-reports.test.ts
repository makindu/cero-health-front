import { describe, expect, it } from 'vitest';
import { cardTable, monthlyTotals, purchaseRegister, purchaseTable, unitPriceOf, type CardLabels, type PurchaseLabels } from './store-reports';
import { stockCard, stockLevel, validateSetting, type StoreMovement } from './store-rules';

const mv = (o: Partial<StoreMovement> & { id: string; at: string; delta: number }): StoreMovement => ({ by: 'x', storeId: 'S', itemId: 'I1', lotId: 'L1', lotNumber: 'N1', kind: 'receive', ...o });
const at = (day: string): string => `${day}T10:00:00`;
const items = [{ id: 'I1', label: 'Papier A4', unit: 'rame' }, { id: 'I2', label: 'Stylos', unit: 'pièce' }];
const moves: StoreMovement[] = [
  mv({ id: 'a', at: at('2026-11-05'), delta: 10, value: 5000, supplierName: 'Papeterie Kivu', ref: 'BL-1' }),
  mv({ id: 'b', at: at('2026-11-20'), delta: 100, itemId: 'I2', value: 3000 }),
  mv({ id: 'c', at: at('2026-12-02'), delta: 4, value: 2000, supplierName: 'Papeterie Kivu' }),
  mv({ id: 'd', at: at('2026-12-03'), delta: -2, kind: 'issue', value: -1000 }),
  mv({ id: 'e', at: at('2026-12-04'), delta: 5, itemId: 'I2' }),
];
const L: PurchaseLabels = {
  money: (n) => `$${(n / 100).toFixed(2)}`, number: (n) => String(n), date: (d) => d, unknown: '—', title: 'Registre', store: 'Magasin', period: 'p', generated: 'g',
  headers: ['Date', 'Fournisseur', 'Désignation', 'Quantité', 'P.U.', 'P.T.'], monthTotal: (m) => `Total ${m}`, grandTotal: 'Total général', withoutPrice: (n) => `${n} sans prix`, empty: 'vide', signature: [],
};

describe('seuils', () => {
  it('valide alarme et maximum', () => {
    expect(validateSetting({})).toBeNull();
    expect(validateSetting({ alarm: 0, max: 0 })).toBeNull();
    expect(validateSetting({ alarm: -1 })).toBe('alarmInvalid');
    expect(validateSetting({ max: 1.234 })).toBe('maxInvalid');
    expect(validateSetting({ alarm: 10, max: 5 })).toBe('maxBelowAlarm');
  });
  it('niveau du stock', () => {
    expect(stockLevel(5, { alarm: 5 })).toBe('low');
    expect(stockLevel(6, { alarm: 5, max: 10 })).toBe('ok');
    expect(stockLevel(11, { alarm: 5, max: 10 })).toBe('over');
    expect(stockLevel(0, undefined)).toBe('ok');
  });
});

describe('registre des achats', () => {
  it('ne garde que les entrées de la période (bornes comprises), dans l\'ordre du temps', () => {
    const rows = purchaseRegister(moves, items, '2026-11-05', '2026-12-03');
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(rows[0]).toMatchObject({ label: 'Papier A4', supplier: 'Papeterie Kivu', quantity: 10, unitPrice: 500, total: 5000, ref: 'BL-1' });
  });
  it('un prix inconnu reste inconnu, jamais un faux zéro', () => {
    const rows = purchaseRegister(moves, items, '2026-12-04', '2026-12-04');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.unitPrice).toBeUndefined();
    expect(rows[0]!.total).toBeUndefined();
  });
  it('totaux par mois, lignes sans prix comptées à part', () => {
    const rows = purchaseRegister(moves, items, '2026-11-01', '2026-12-31');
    expect(monthlyTotals(rows)).toEqual([{ month: '2026-11', count: 2, total: 8000, unknown: 0 }, { month: '2026-12', count: 2, total: 2000, unknown: 1 }]);
  });
  it('tableau : total après chaque mois, puis total général', () => {
    const t = purchaseTable(purchaseRegister(moves, items, '2026-11-01', '2026-12-31'), L);
    expect(t.rows).toHaveLength(7);
    expect(t.rows[2]![2]).toBe('Total 2026-11');
    expect(t.rows[2]![5]).toBe('$80.00');
    expect(t.rows[5]![5]).toBe('$20.00 (1 sans prix)');
    expect(t.rows[6]![5]).toBe('$100.00');
    expect(t.totalRows).toEqual([2, 5, 6]);
    expect(t.rows[0]).toEqual(['2026-11-05', 'Papeterie Kivu', 'Papier A4 (BL-1)', '10 rame', '$5.00', '$50.00']);
    expect(t.rows[1]![1]).toBe('—');
  });
});

describe('fiche de stock', () => {
  it('prix unitaire d\'un mouvement', () => {
    expect(unitPriceOf({ delta: -4, value: -2000 })).toBe(500);
    expect(unitPriceOf({ delta: 3 })).toBeUndefined();
  });
  it('colonnes : entrée, sortie, reste, prix unitaire, valeur', () => {
    const CL: CardLabels = { ...L, title: 't', generated: 'g', kind: (k) => k, facts: { item: '', store: '', location: '', pack: '', alarm: '', max: '' }, headers: ['d', 'o', 'p', 'e', 's', 'r', 'pu', 'v'], none: '—', signature: [] };
    const card = stockCard(moves, 'I1');
    const t = cardTable({ itemLabel: 'Papier A4', itemCode: '', storeName: 'S', unit: 'rame', rows: card.rows, expiries: { L1: '2030-01-01' } }, CL);
    expect(t.rows[0]).toEqual(['2026-11-05T10:00:00', 'receive · Papeterie Kivu · BL-1', '2030-01-01', '10', '', '10', '$5.00', '$50.00']);
    expect(t.rows[2]).toEqual(['2026-12-03T10:00:00', 'issue', '2030-01-01', '', '2', '12', '$5.00', '$10.00']);
  });
});
