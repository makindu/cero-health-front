import { describe, expect, it } from 'vitest';
import { displayToIso, isoToDisplay, maskDate } from './date-field';

describe('champ date jj/mm/aaaa', () => {
  it('affiche toujours jour/mois/année', () => {
    expect(isoToDisplay('2026-11-14')).toBe('14/11/2026');
    expect(isoToDisplay('')).toBe('');
    expect(isoToDisplay('14/11/2026')).toBe('');
  });

  it('pose les « / » pendant la frappe et ignore les lettres', () => {
    expect(maskDate('1')).toBe('1');
    expect(maskDate('141')).toBe('14/1');
    expect(maskDate('14112026')).toBe('14/11/2026');
    expect(maskDate('14/11/20269999')).toBe('14/11/2026');
    expect(maskDate('ab1c4')).toBe('14');
  });

  it('convertit en ISO seulement une vraie date du calendrier', () => {
    expect(displayToIso('14/11/2026')).toBe('2026-11-14');
    expect(displayToIso('29/02/2024')).toBe('2024-02-29');
    expect(displayToIso('29/02/2026')).toBe('');
    expect(displayToIso('31/04/2026')).toBe('');
    expect(displayToIso('14/11/26')).toBe('');
    expect(displayToIso('01/05/0001')).toBe('');
  });
});
