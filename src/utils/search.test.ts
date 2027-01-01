import { describe, expect, it } from 'vitest';
import { foldSearch, matchesSearch } from './search';

describe('recherche tolérante', () => {
  it('ignore la casse, les accents et les apostrophes typographiques', () => {
    expect(foldSearch('  HÉMOGRAMME   Complet ')).toBe('hemogramme complet');
    expect(foldSearch('Sucre d’urine')).toBe(foldSearch("sucre d'urine"));
    expect(foldSearch('Cœur')).toBe('coeur');
  });

  it('trouve un examen quelle que soit la façon de le taper', () => {
    const label = "(Bandellette) Sucre d’urine";
    expect(matchesSearch("sucre d'urine", label)).toBe(true);
    expect(matchesSearch('BANDELLETTE', label)).toBe(true);
    expect(matchesSearch('urine sucre', label)).toBe(true);        // mots dans n'importe quel ordre
    expect(matchesSearch('hemogramme', 'Hémogramme complet (HC)', 'LAB-001')).toBe(true);
    expect(matchesSearch('lab-001', 'Hémogramme', 'LAB-001')).toBe(true);
    expect(matchesSearch('glycemie', 'Hémogramme')).toBe(false);
    expect(matchesSearch('', 'Hémogramme')).toBe(true);
    expect(matchesSearch('   ', 'Hémogramme')).toBe(true);
  });
});
