import { describe, expect, it } from 'vitest';
import { NO_UNIT, amountOf, checkCatalogDraft, fineOf, formatAmount, isFinePrice, matchesPharmacyFilter, matchesQuery, parsePrice, suggestCode, toFine, unitOptions } from './catalog-rules';

const existing = [
  { id: 'a', code: 'PHA-001', label: 'Paracétamol 500 mg', category: 'pharmacy' as const },
  { id: 'b', code: 'LAB-NFS', label: 'NFS', category: 'laboratory' as const },
  { id: 'c', code: 'PHA-007', label: 'Amoxicilline', category: 'pharmacy' as const },
];

describe('recherche', () => {
  it('ignore accents et casse, cherche dans plusieurs champs, vide = tout', () => {
    expect(matchesQuery('paracetamol', 'Paracétamol 500 mg', 'PHA-001')).toBe(true);
    expect(matchesQuery('  PHA-0 ', 'Autre', 'pha-001')).toBe(true);
    expect(matchesQuery('', 'x')).toBe(true);
    expect(matchesQuery('zzz', 'Paracétamol', null)).toBe(false);
  });
});

describe('catalogue — règles de saisie', () => {
  it('lit les prix avec virgule ou point et refuse le reste', () => {
    expect(parsePrice('12,5')).toBe(12.5);
    expect(parsePrice(' 3.50 ')).toBe(3.5);
    for (const bad of ['', '0', '-2', 'abc', '1,234', '1.2.3']) expect(parsePrice(bad)).toBeNull();
  });

  it('prix exact à 4 décimales (comprimé à 0,0357 $) et bruit de tableur effacé', () => {
    expect(parsePrice('0.0357', 4)).toBe(0.0357);
    expect(parsePrice('0,014', 4)).toBe(0.014);
    expect(parsePrice('0.014')).toBeNull();
    expect(parsePrice('0.03571', 4)).toBeNull();
    expect(parsePrice('0.07000000000000001')).toBe(0.07);
    expect(parsePrice('0.008999999999999999', 4)).toBe(0.009);
    expect(parsePrice('1e3', 4)).toBeNull();
  });

  it('prix fin : conversions exactes et affichage', () => {
    expect(toFine(0.0357)).toBe(357);
    expect(toFine(0.014)).toBe(140);
    expect(toFine(50)).toBe(500000);
    const fine = { price: { minor: 4, currency: 'USD' }, priceFine: 357 };
    const whole = { price: { minor: 5000, currency: 'USD' } };
    expect([fineOf(fine), amountOf(fine), isFinePrice(fine)]).toEqual([357, 0.0357, true]);
    expect([fineOf(whole), amountOf(whole), isFinePrice(whole)]).toEqual([500000, 50, false]);
    expect([formatAmount(0.0357), formatAmount(0.07), formatAmount(50), formatAmount(0.5)]).toEqual(['0,0357', '0,07', '50,00', '0,50']);
  });

  it('le contrôle de saisie suit le nombre de décimales demandé', () => {
    const draft = { code: 'PHA-099', label: 'Novalgine comprimé', price: '0,0357', category: 'pharmacy' as const };
    expect(checkCatalogDraft(draft, existing)).toContain('priceInvalid');
    expect(checkCatalogDraft(draft, existing, undefined, 4)).toEqual([]);
  });

  it('propose le code suivant sans réutiliser un existant', () => {
    expect(suggestCode('pharmacy', existing)).toBe('PHA-008');
    expect(suggestCode('laboratory', existing)).toBe('LAB-001');
  });

  it('accepte une saisie valide', () => {
    expect(checkCatalogDraft({ code: 'pha-010', label: 'Ibuprofène 400 mg', price: '2,5', category: 'pharmacy' }, existing)).toEqual([]);
  });

  it('refuse code et désignation déjà pris (sans tenir compte de la casse ni des espaces)', () => {
    const p = checkCatalogDraft({ code: 'pha-001', label: '  amoxicilline ', price: '1', category: 'pharmacy' }, existing);
    expect(p).toContain('codeTaken');
    expect(p).toContain('labelTaken');
  });

  it('une modification ne se heurte pas à elle-même', () => {
    expect(checkCatalogDraft({ code: 'PHA-001', label: 'Paracétamol 500 mg', price: '1', category: 'pharmacy' }, existing, 'a')).toEqual([]);
  });

  it('refuse code mal formé, désignation trop courte et prix nul', () => {
    expect(checkCatalogDraft({ code: 'a b', label: 'x', price: '0', category: 'laboratory' }, existing)).toEqual(['codeInvalid', 'labelLength', 'priceInvalid']);
  });

  it('les accents ne distinguent pas deux désignations', () => {
    expect(checkCatalogDraft({ code: 'PHA-020', label: 'Paracetamol 500 mg', price: '1', category: 'pharmacy' }, [...existing, { id: 'z', code: 'PHA-021', label: 'Paracétamol 500 mg', category: 'pharmacy' as const }])).toContain('labelTaken');
  });

  it('la même désignation peut exister dans une autre catégorie', () => {
    expect(checkCatalogDraft({ code: 'LAB-002', label: 'Amoxicilline', price: '1', category: 'laboratory' }, existing)).toEqual([]);
  });

  it('filtre les médicaments par famille et par unité', () => {
    const items = [
      { nature: 'medication' as const, unit: 'Comprimé' }, { nature: 'medication' as const, unit: 'Ampoule' },
      { nature: 'consumable' as const, unit: 'Pièce' }, { nature: 'consumable' as const }, {},
    ];
    const pick = (nature: string, unit: string) => items.filter((i) => matchesPharmacyFilter(i, { nature, unit })).length;
    expect(pick('', '')).toBe(5);
    expect(pick('medication', '')).toBe(2);
    expect(pick('consumable', '')).toBe(2);
    expect(pick('', 'Comprimé')).toBe(1);
    expect(pick('consumable', 'Comprimé')).toBe(0);
    expect(pick('', NO_UNIT)).toBe(2);
    expect(pick('consumable', NO_UNIT)).toBe(1);
    expect(unitOptions(items)).toEqual(['Ampoule', 'Comprimé', 'Pièce']);
  });
});
