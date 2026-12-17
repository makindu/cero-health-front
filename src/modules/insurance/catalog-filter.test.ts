import { describe, expect, it } from 'vitest';
import { money } from '@/core/money/money';
import type { CatalogItem } from '@/core/pricing/types';
import type { PriceRule } from '../tariffs/price-grid';
import { filterCatalog, filterRules, pageSlice } from './catalog-filter';

const it_ = (code: string, label: string, category: CatalogItem['category'], active = true): CatalogItem => ({ id: code, code, label, category, price: money(100, 'USD'), active });
const items = [it_('LAB-001', 'Widal', 'laboratory'), it_('PHA-001', 'Paracétamol', 'pharmacy'), it_('PHA-002', 'Amoxicilline', 'pharmacy', false), it_('CONS-001', 'Consultation', 'consultation')];

describe('filtres du catalogue', () => {
  it('recherche sans accents ni casse, sur la désignation et le code', () => {
    expect(filterCatalog(items, { query: 'paracetamol', category: 'all', status: 'all' }).map((i) => i.code)).toEqual(['PHA-001']);
    expect(filterCatalog(items, { query: 'lab-0', category: 'all', status: 'all' }).map((i) => i.code)).toEqual(['LAB-001']);
  });
  it('famille et état se combinent ; tri par désignation', () => {
    expect(filterCatalog(items, { query: '', category: 'pharmacy', status: 'all' }).map((i) => i.label)).toEqual(['Amoxicilline', 'Paracétamol']);
    expect(filterCatalog(items, { query: '', category: 'pharmacy', status: 'inactive' }).map((i) => i.code)).toEqual(['PHA-002']);
    expect(filterCatalog(items, { query: '', category: 'all', status: 'active' })).toHaveLength(3);
  });
  it('ne modifie pas la liste source', () => {
    const copy = [...items];
    filterCatalog(items, { query: '', category: 'all', status: 'all' });
    expect(items).toEqual(copy);
  });
});

describe('filtres de la grille', () => {
  const rules: PriceRule[] = [
    { id: 'r1', itemCode: 'LAB-001', categoryId: 'ABONNE', price: 500, validFrom: '2023-01-01' },
    { id: 'r2', itemCode: 'PHA-001', age: 'child', price: 50, validFrom: '2023-01-01' },
    { id: 'r3', itemCode: 'PHA-001', categoryId: 'CAT_B', age: 'child', price: 40, validFrom: '2024-01-01' },
  ];
  const labelOf = (c: string) => items.find((i) => i.code === c)?.label ?? c;
  it('catégorie, « sans catégorie », âge et recherche', () => {
    expect(filterRules(rules, labelOf, { query: '', categoryId: 'CAT_B', age: 'all' }).map((r) => r.id)).toEqual(['r3']);
    expect(filterRules(rules, labelOf, { query: '', categoryId: 'none', age: 'all' }).map((r) => r.id)).toEqual(['r2']);
    expect(filterRules(rules, labelOf, { query: '', categoryId: 'all', age: 'child' }).map((r) => r.id)).toEqual(['r3', 'r2']);
    expect(filterRules(rules, labelOf, { query: 'widal', categoryId: 'all', age: 'all' }).map((r) => r.id)).toEqual(['r1']);
  });
});

describe('pagination', () => {
  const rows = Array.from({ length: 25 }, (_, i) => i + 1);
  it('découpe en pages et borne la page demandée', () => {
    expect(pageSlice(rows, 1, 10).rows).toHaveLength(10);
    expect(pageSlice(rows, 3, 10).rows).toEqual([21, 22, 23, 24, 25]);
    expect(pageSlice(rows, 9, 10).page).toBe(3);
    expect(pageSlice(rows, 0, 10).page).toBe(1);
    expect(pageSlice([], 4, 10)).toEqual({ rows: [], page: 1 });
  });
});
