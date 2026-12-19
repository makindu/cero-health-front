import { describe, expect, it } from 'vitest';
import { checkSpec, effectiveBounds, emptySpec, evaluate, parseNumber, parseRangeText, partsFor, rangeLabel, usedAsComponent, type LabSpec } from './lab-specs';

const item = (id: string, code = id.toUpperCase()) => ({ id, code, label: `Examen ${code}` });
const spec = (itemId: string, patch: Partial<LabSpec> = {}): LabSpec => ({ ...emptySpec(itemId), ...patch });

describe('fiches techniques des examens', () => {
  it('lit les nombres avec virgule ou point, refuse le reste', () => {
    expect(parseNumber('4,5')).toBe(4.5);
    expect(parseNumber(' 12 ')).toBe(12);
    expect(parseNumber('-3.2')).toBe(-3.2);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('4,5,6')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
  it('lit un texte de valeurs de référence', () => {
    expect(parseRangeText('4,0 - 10,0')).toEqual({ low: 4, high: 10 });
    expect(parseRangeText('4–10 g/dL')).toEqual({ low: 4, high: 10 });
    expect(parseRangeText('< 5')).toEqual({ low: null, high: 5 });
    expect(parseRangeText('≥ 3,5')).toEqual({ low: 3.5, high: null });
    expect(parseRangeText('10 - 4')).toBeNull();
    expect(parseRangeText('Négatif')).toBeNull();
  });
  it('affiche les valeurs de référence', () => {
    expect(rangeLabel({ low: 4, high: 10.5, refText: '' })).toBe('4 – 10,5');
    expect(rangeLabel({ low: null, high: 5, refText: '' })).toBe('≤ 5');
    expect(rangeLabel({ low: null, high: null, refText: 'Négatif' })).toBe('Négatif');
  });
  it('contrôle la valeur saisie : dans les bornes, en dessous, au-dessus, pas un nombre, sans bornes', () => {
    const p = { low: 4, high: 10 };
    expect(evaluate('7', p)).toEqual({ kind: 'ok', flag: 'normal' });
    expect(evaluate('4', p)).toEqual({ kind: 'ok', flag: 'normal' });
    expect(evaluate('10', p)).toEqual({ kind: 'ok', flag: 'normal' });
    expect(evaluate('3,9', p)).toEqual({ kind: 'ok', flag: 'abnormal', direction: 'low' });
    expect(evaluate('10,1', p)).toEqual({ kind: 'ok', flag: 'abnormal', direction: 'high' });
    expect(evaluate('beaucoup', p)).toEqual({ kind: 'notNumber' });
    expect(evaluate('', p)).toEqual({ kind: 'none' });
    expect(evaluate('99', { low: null, high: null })).toEqual({ kind: 'none' });
    expect(evaluate('99', { low: null, high: 50 })).toEqual({ kind: 'ok', flag: 'abnormal', direction: 'high' });
  });
  it('borne effective : la fiche d\'abord, sinon le texte saisi par le laborantin', () => {
    expect(effectiveBounds({ low: 1, high: 2 }, '5-9')).toEqual({ low: 1, high: 2 });
    expect(effectiveBounds({ low: null, high: null }, '5-9')).toEqual({ low: 5, high: 9 });
    expect(effectiveBounds({ low: null, high: null }, 'Négatif')).toEqual({ low: null, high: null });
  });
  it('un examen composé donne ses composants comme paramètres ; un examen simple, lui-même', () => {
    const catalog = [item('nfs'), item('hb'), item('gb'), item('gly')];
    const specs = [spec('nfs', { components: ['hb', 'gb'] }), spec('hb', { unit: 'g/dL', low: 12, high: 16 })];
    const parts = partsFor(catalog[0]!, specs, catalog);
    expect(parts.map((x) => x.code)).toEqual(['HB', 'GB']);
    expect(parts[0]).toMatchObject({ unit: 'g/dL', low: 12, high: 16 });
    expect(parts[1]).toMatchObject({ unit: '', low: null, high: null });
    expect(partsFor(catalog[3]!, specs, catalog).map((x) => x.code)).toEqual(['GLY']);
  });
  it('contrôle de la fiche : bornes, composition sur une seule profondeur', () => {
    const labItemIds = new Set(['nfs', 'hb', 'gb', 'gly']);
    const others = [spec('hb'), spec('gb', { components: ['hb'] })];
    const ctx = { labItemIds, others };
    expect(checkSpec(spec('gly', { low: 5, high: 1 }), ctx)).toBe('boundsOrder');
    expect(checkSpec(spec('gly', { low: 1, high: 5 }), ctx)).toBeNull();
    expect(checkSpec(spec('nfs', { components: ['nfs'] }), ctx)).toBe('selfComponent');
    expect(checkSpec(spec('nfs', { components: ['inconnu'] }), ctx)).toBe('componentNotLab');
    expect(checkSpec(spec('nfs', { components: ['gb'] }), ctx)).toBe('componentIsComposite');
    expect(checkSpec(spec('nfs', { components: ['hb', 'hb'] }), ctx)).toBe('duplicateComponent');
    expect(checkSpec(spec('nfs', { components: ['hb'], low: 1 }), ctx)).toBe('compositeHasRange');
    expect(checkSpec(spec('nfs', { components: ['hb', 'gly'] }), ctx)).toBeNull();
  });
  it('un composant ne peut pas devenir composé', () => {
    expect(usedAsComponent('hb', [spec('nfs', { components: ['hb'] })])).toBe(true);
    expect(usedAsComponent('nfs', [spec('nfs', { components: ['hb'] })])).toBe(false);
  });
});
