import { describe, expect, it } from 'vitest';
import { canonicalUnit, natureOf } from './import-vocabulary';

describe('vocabulaire d\'importation (pharmacie)', () => {
  it('range les écritures d\'une même unité sous un seul nom', () => {
    for (const raw of ['ces', 'cés', 'CES', ' co ', 'Cés']) expect(canonicalUnit(raw)).toBe('Comprimé');
    for (const raw of ['Amp', 'amp', 'AMPOULE']) expect(canonicalUnit(raw)).toBe('Ampoule');
    for (const raw of ['fl', 'FL', 'Flacon']) expect(canonicalUnit(raw)).toBe('Flacon');
    expect(canonicalUnit('caps.')).toBe('Capsule');
    expect(canonicalUnit('boîte')).toBe('Boîte');
    expect(canonicalUnit('boite')).toBe('Boîte');
    expect(canonicalUnit('l')).toBe('Litre');
    expect(canonicalUnit('surop')).toBe('Sirop');
    expect(canonicalUnit('pièce')).toBe('Pièce');
  });

  it('garde telle quelle une unité inconnue ou chiffrée, sans deviner', () => {
    expect(canonicalUnit('30 cés')).toBe('30 cés');
    expect(canonicalUnit('100ml')).toBe('100ml');
    expect(canonicalUnit('fl:50gr')).toBe('fl:50gr');
    expect(canonicalUnit('  Plaquette   de  10 ')).toBe('Plaquette de 10');
    expect(canonicalUnit('')).toBe('');
  });

  it('lit la famille : médicament, consommable, dispositif médical', () => {
    expect(natureOf('Médicament')).toBe('medication');
    expect(natureOf('médicaments')).toBe('medication');
    expect(natureOf('Consommable')).toBe('consumable');
    expect(natureOf('Dispositif médical')).toBe('medical_device');
    expect(natureOf('Matériel médical')).toBe('medical_device');
    expect(natureOf('Cosmétique')).toBeUndefined();
  });
});
