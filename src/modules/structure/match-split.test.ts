import { describe, expect, it } from 'vitest';
import { splitMatch } from './match-split';

describe('splitMatch', () => {
  it('met en évidence sans tenir compte de la casse ni des accents', () => {
    expect(splitMatch('Département technique et logistique', 'LOGIST')).toEqual([{ text: 'Département technique et ', hit: false }, { text: 'logist', hit: true }, { text: 'ique', hit: false }]);
    expect(splitMatch('Médico-social', 'medico')).toEqual([{ text: 'Médico', hit: true }, { text: '-social', hit: false }]);
    expect(splitMatch('Hémodialyse', 'e')).toEqual([{ text: 'H', hit: false }, { text: 'é', hit: true }, { text: 'modialys', hit: false }, { text: 'e', hit: true }]);
  });
  it('rend le texte tel quel sans recherche ni correspondance', () => {
    expect(splitMatch('Caisse', '')).toEqual([{ text: 'Caisse', hit: false }]);
    expect(splitMatch('Caisse', 'zzz')).toEqual([{ text: 'Caisse', hit: false }]);
    expect(splitMatch('', 'a')).toEqual([{ text: '', hit: false }]);
  });
  it('reconstitue exactement le texte d\'origine', () => {
    const text = 'Service de Réadaptation Fonctionnelle';
    expect(splitMatch(text, 'ion').map((p) => p.text).join('')).toBe(text);
  });
});
