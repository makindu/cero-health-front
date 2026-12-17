import { describe, expect, it } from 'vitest';
import { money } from '@/core/money/money';
import type { CatalogItem } from '@/core/pricing/types';
import { ageGroupOf, priceItemFor, resolveRule, type PriceRule } from './price-grid';

const item: CatalogItem = { id: 'i1', code: 'SRV-001', label: 'Corset', category: 'procedure', price: money(5000, 'USD'), active: true };
const rule = (over: Partial<PriceRule>): PriceRule => ({ id: `r-${Math.random()}`, itemCode: 'SRV-001', price: 1200, validFrom: '2023-06-28', ...over });
const DAY = '2026-12-18';

describe('tranche d\'âge', () => {
  it('16 ans révolus = adulte (le jour même de l\'anniversaire), avant = enfant', () => {
    expect(ageGroupOf('2010-12-19', DAY)).toBe('child'); // 15 ans, anniversaire demain
    expect(ageGroupOf('2010-12-18', DAY)).toBe('adult'); // 16 ans aujourd'hui
    expect(ageGroupOf('2000-01-01', DAY)).toBe('adult');
    expect(ageGroupOf('2020-05-05', DAY)).toBe('child');
  });
  it('date de naissance inconnue, illisible ou future : undefined', () => {
    expect(ageGroupOf(undefined, DAY)).toBeUndefined();
    expect(ageGroupOf('pas une date', DAY)).toBeUndefined();
    expect(ageGroupOf('2030-01-01', DAY)).toBeUndefined();
  });
});

describe('résolution du prix', () => {
  it('sans règle : prix du catalogue inchangé', () => {
    const r = priceItemFor(item, [], { date: DAY });
    expect(r.item.price.minor).toBe(5000);
    expect(r.rule).toBeUndefined();
  });

  it('catégorie ET âge : la règle la plus précise gagne, catégorie avant âge', () => {
    const rules = [rule({ id: 'a', age: 'child', price: 1200 }), rule({ id: 'b', categoryId: 'CAT_B', price: 3000 }), rule({ id: 'c', categoryId: 'CAT_B', age: 'child', price: 900 })];
    expect(resolveRule(rules, 'SRV-001', { date: DAY, categoryId: 'CAT_B', age: 'child' })?.id).toBe('c');
    expect(resolveRule(rules, 'SRV-001', { date: DAY, categoryId: 'CAT_B', age: 'adult' })?.id).toBe('b');
    expect(resolveRule(rules, 'SRV-001', { date: DAY, categoryId: 'CAT_D', age: 'child' })?.id).toBe('a');
    expect(resolveRule(rules, 'SRV-001', { date: DAY, categoryId: 'CAT_D', age: 'adult' })).toBeUndefined();
  });

  it('un âge inconnu ne déclenche pas une règle réservée à une tranche d\'âge', () => {
    expect(resolveRule([rule({ age: 'child' })], 'SRV-001', { date: DAY })).toBeUndefined();
    expect(resolveRule([rule({})], 'SRV-001', { date: DAY })?.price).toBe(1200);
  });

  it('dates : période respectée, la plus récente l\'emporte, ancienne version conservée', () => {
    const rules = [rule({ id: 'old', validFrom: '2021-01-01', validTo: '2023-06-27', price: 575 }), rule({ id: 'new', validFrom: '2023-06-28', price: 1200 })];
    expect(resolveRule(rules, 'SRV-001', { date: '2022-05-01' })?.id).toBe('old');
    expect(resolveRule(rules, 'SRV-001', { date: '2023-06-27' })?.id).toBe('old');
    expect(resolveRule(rules, 'SRV-001', { date: '2023-06-28' })?.id).toBe('new');
    expect(resolveRule(rules, 'SRV-001', { date: '2020-12-31' })).toBeUndefined();
    expect(resolveRule([rule({ id: 'x', validFrom: '2021-01-01', validTo: '2021-12-31' }), rule({ id: 'y', validFrom: '2021-06-01' })], 'SRV-001', { date: '2021-07-01' })?.id).toBe('y');
  });

  it('ne touche pas une autre prestation et n\'altère pas le catalogue', () => {
    const r = priceItemFor(item, [rule({ itemCode: 'AUTRE' })], { date: DAY });
    expect(r.item).toBe(item);
    const p = priceItemFor(item, [rule({ price: 777 })], { date: DAY });
    expect(p.item.price.minor).toBe(777);
    expect(item.price.minor).toBe(5000);
  });
});
