import { describe, expect, it } from 'vitest';
import { testLinesFrom } from './lab-api';
import { boundsFor, emptyRange, flagFor, rangeProblems, rangeRowFromApi, rangeRowToWire, type LabRangeRow } from './lab-ranges';
import { specFromApi } from './lab-specs-api';
import type { LabPart } from './lab-specs';

const row = (patch: Partial<LabRangeRow>): LabRangeRow => ({ ...emptyRange(), ...patch });
const part = (patch: Partial<LabPart> = {}): LabPart => ({ code: 'HB', label: 'Hémoglobine', itemId: '', unit: 'g/dL', low: 12, high: 16, refText: '', ...patch });
const value = (v: string, referenceRange: string) => ({ code: 'HB', value: v, unit: 'g/dL', referenceRange, flag: 'unspecified' as const, comment: '' });

describe('plages de référence conditionnelles', () => {
  it('relit une plage du serveur et la renvoie telle quelle', () => {
    const r = rangeRowFromApi({ sex: 'F', age_min: 0, age_max: 28, age_unit: 'days', context: null, low: 14, high: 24.5, ref_text: null });
    expect(r).toEqual({ sex: 'F', ageMin: '0', ageMax: '28', ageUnit: 'days', context: '', low: '14', high: '24,5', refText: '' });
    expect(rangeRowToWire(r)).toEqual({ sex: 'F', age_min: 0, age_max: 28, age_unit: 'days', context: null, low: 14, high: 24.5, ref_text: null });
    // sans âge, l'unité n'est pas envoyée
    expect(rangeRowToWire(row({ sex: 'M', low: '13', high: '18' }))).toMatchObject({ sex: 'M', age_min: null, age_max: null, age_unit: null, low: 13, high: 18 });
  });

  it('signale les mêmes problèmes que le serveur', () => {
    expect(rangeProblems([row({ low: '1', high: '2' })])).toEqual(['noCondition']);
    expect(rangeProblems([row({ sex: 'F' })])).toEqual(['empty']);
    expect(rangeProblems([row({ sex: 'F', low: '5', high: '1' })])).toEqual(['bounds']);
    expect(rangeProblems([row({ sex: 'F', low: 'abc' })])).toEqual(['bounds']);
    expect(rangeProblems([row({ ageMin: '1,5', low: '1' })])).toEqual(['ageInvalid']);
    expect(rangeProblems([row({ ageMin: '5', ageMax: '5', low: '1' })])).toEqual(['ageOrder']);
    expect(rangeProblems([row({ sex: 'F', low: '1' }), row({ sex: 'F', high: '3' })])).toEqual([null, 'duplicate']);
    expect(rangeProblems([row({ sex: 'F', low: '1' }), row({ sex: 'M', low: '1' }), row({ context: 'Grossesse', sex: 'F', low: '2' })])).toEqual([null, null, null]);
    expect(rangeProblems([row({ context: 'Grossesse', low: '1' })])).toEqual([null]);
  });

  it('la plage choisie à la saisie l\'emporte sur la plage figée', () => {
    expect(boundsFor(part(), '12 – 16')).toEqual({ low: 12, high: 16 });
    expect(boundsFor(part(), '')).toEqual({ low: 12, high: 16 });
    expect(boundsFor(part(), '11 – 14')).toEqual({ low: 11, high: 14 });
    expect(boundsFor(part(), 'texte libre')).toEqual({ low: 12, high: 16 });
    expect(boundsFor(part({ low: null, high: null, refText: 'Négatif' }), 'Négatif')).toEqual({ low: null, high: null });
  });

  it('calcule l\'indicateur à envoyer au serveur sur la plage retenue', () => {
    expect(flagFor(part(), value('15', '12 – 16')).flag).toBe('normal');
    expect(flagFor(part(), value('15', '11 – 14')).flag).toBe('abnormal');   // même valeur, autre plage choisie
    expect(flagFor(part(), value('9', '12 – 16')).flag).toBe('abnormal');
    expect(flagFor(part(), value('', '12 – 16')).flag).toBe('unspecified');
    expect(flagFor(part(), value('abc', '12 – 16')).flag).toBe('unspecified');
    expect(flagFor(undefined, value('9', '')).flag).toBe('unspecified');
  });

  it('la fiche et la demande du serveur portent les plages, la plage appliquée et les situations proposées', () => {
    const spec = specFromApi({ id: 4, unit: 'g/dL', ref_low: 12, ref_high: 17, components: [], ranges: [{ sex: 'M', low: 13, high: 18 }, { sex: 'F', context: 'Grossesse', low: 11, high: 14 }] });
    expect(spec.ranges).toHaveLength(2);
    expect(spec.ranges![1]).toMatchObject({ sex: 'F', context: 'Grossesse', low: '11', high: '14' });
    const lines = testLinesFrom([{ code: 'HB', label: 'Hémoglobine', unit: 'g/dL', ref_low: 12, ref_high: 16, reference_range: '12 – 16', ref_label: 'Femme', alternatives: [{ context: 'Grossesse', label: 'Femme · Grossesse', reference_range: '11 – 14', low: 11, high: 14 }], parent_code: null }]);
    const p = lines[0]!.parts![0]!;
    expect(p.refLabel).toBe('Femme');
    expect(p.alternatives).toEqual([{ context: 'Grossesse', label: 'Femme · Grossesse', referenceRange: '11 – 14' }]);
  });
});
