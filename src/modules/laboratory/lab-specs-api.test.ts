import { describe, expect, it } from 'vitest';
import { labOrderFrom, testLinesFrom } from './lab-api';
import { specFromApi } from './lab-specs-api';
import { orderParts } from './lab-rules';

describe('fiches techniques et examens composés du serveur', () => {
  it('lit la fiche d\'un examen simple et la composition d\'un examen composé', () => {
    expect(specFromApi({ id: 5, unit: 'g/L', ref_low: 4, ref_high: 10, ref_text: null, components: [] })).toMatchObject({ itemId: '5', unit: 'g/L', low: 4, high: 10, refText: '', components: [] });
    expect(specFromApi({ id: 7, unit: null, ref_low: null, ref_high: null, ref_text: null, components: [5, 6] })).toMatchObject({ itemId: '7', low: null, components: ['5', '6'] });
  });

  it('regroupe les paramètres sous leur examen composé', () => {
    const lines = testLinesFrom([
      { code: 'HEMO', label: 'Hémogramme', is_group: true, parent_code: null },
      { code: 'GB', label: 'GB', unit: 'g/L', ref_low: 4, ref_high: 10, reference_range: '4 – 10', parent_code: 'HEMO' },
      { code: 'GR', label: 'GR', unit: 'T/L', ref_low: null, ref_high: null, reference_range: 'Variable', parent_code: 'HEMO' },
      { code: 'GLU', label: 'Glycémie', is_group: false, parent_code: null, unit: 'mmol/L', ref_low: null, ref_high: 6.1, reference_range: '≤ 6,1' },
    ]);
    expect(lines.map((l) => l.code)).toEqual(['HEMO', 'GLU']);
    expect(lines[0]!.parts!.map((p) => p.code)).toEqual(['GB', 'GR']);
    expect(lines[0]!.parts![0]).toMatchObject({ unit: 'g/L', low: 4, high: 10, refText: '' });
    expect(lines[0]!.parts![1]).toMatchObject({ low: null, high: null, refText: 'Variable' });
    expect(lines[1]!.parts).toHaveLength(1);
    expect(lines[1]!.parts![0]).toMatchObject({ code: 'GLU', high: 6.1 });
  });

  it('la demande expose les paramètres à saisir, pas la ligne du groupe, et ses résultats par code', () => {
    const view = labOrderFrom({
      id: 1, number: 'LAB-2026-00001', patient_id: 3, status: 'inProgress', priority: 'routine', requested_at: 't',
      tests: [
        { code: 'HEMO', label: 'Hémogramme', is_group: true, parent_code: null, value: null },
        { code: 'GB', label: 'GB', parent_code: 'HEMO', value: '7', unit: 'g/L', reference_range: '4 – 10', flag: 'normal', ref_low: 4, ref_high: 10 },
        { code: 'GR', label: 'GR', parent_code: 'HEMO', value: null, ref_low: null, ref_high: null },
      ],
    });
    expect(view.order.tests.map((t) => t.label)).toEqual(['Hémogramme']);
    expect(orderParts(view.order).map((p) => p.code)).toEqual(['GB', 'GR']);
    expect(view.order.results.map((r) => r.code)).toEqual(['GB']);
  });
});
