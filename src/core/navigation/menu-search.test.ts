import { describe, expect, it } from 'vitest';
import { highlightRanges, searchMenu, type MenuEntry } from './menu-search';
import { getNavHighlight, highlightNav } from './nav-highlight';

const entries: MenuEntry[] = [
  { id: 'dashboard', path: '/', label: 'Tableau de bord', group: "Vue d'ensemble" },
  { id: 'lab', path: '/laboratory', label: 'Laboratoire', group: 'Soins et services' },
  { id: 'nursing', path: '/nursing', label: 'Triage et soins infirmiers', group: 'Soins et services' },
  { id: 'hosp', path: '/hospitalization', label: 'Hospitalisation et lits', group: 'Soins et services' },
  { id: 'cash', path: '/cash', label: 'Caisse', group: 'Ressources et finances' },
  { id: 'inv', path: '/inventory', label: 'Stocks et fournisseurs', group: 'Ressources et finances' },
];
const ids = (q: string): string[] => searchMenu(entries, q).map((h) => h.entry.id);

describe('recherche dans le menu', () => {
  it('sans recherche, tout le menu permis est proposé dans l\'ordre', () => {
    expect(ids('')).toEqual(['dashboard', 'lab', 'nursing', 'hosp', 'cash', 'inv']);
    expect(ids('   ')).toHaveLength(6);
  });

  it('ignore la casse et les accents', () => {
    expect(ids('LABORATOIRE')).toEqual(['lab']);
    expect(ids('hospitalisation')).toEqual(['hosp']);
    expect(ids('tableau')).toEqual(['dashboard']);
    expect(ids('Caisse')).toEqual(['cash']);
  });

  it('trouve aussi par le nom du groupe et par plusieurs mots dans n\'importe quel ordre', () => {
    expect(ids('finances')).toEqual(['cash', 'inv']);
    expect(ids('soins infirmiers')).toEqual(['nursing']);
    expect(ids('bord tableau')).toEqual(['dashboard']);
    expect(ids('vue d’ensemble')).toEqual(['dashboard']);   // apostrophe typographique
    expect(ids('inexistant')).toEqual([]);
  });

  it('les noms qui commencent par la recherche passent avant les autres', () => {
    // « Triage et soins infirmiers » a le mot dans son nom ; les deux autres ne l'ont que dans le nom de leur groupe
    expect(ids('soins')).toEqual(['nursing', 'lab', 'hosp']);
    expect(ids('st')).toEqual(['inv']);
  });

  it('indique les parties à mettre en évidence, accents compris', () => {
    const text = 'Hospitalisation et lits';
    expect(highlightRanges(text, 'hospital')).toEqual([[0, 8]]);
    expect(highlightRanges(text, 'HOSPITAL lits')).toEqual([[0, 8], [19, 23]]);
    expect(highlightRanges('Hémogramme', 'hemo')).toEqual([[0, 4]]);
    expect(highlightRanges('Caisse', 'zzz')).toEqual([]);
    expect(highlightRanges('Caisse', '')).toEqual([]);
    expect(highlightRanges('Tableau de bord', 'ab')).toEqual([[1, 3]]);
  });

  it('fusionne les parties qui se touchent', () => {
    expect(highlightRanges('Laboratoire', 'lab bor')).toEqual([[0, 5]]);
  });

  it('l\'entrée mise en évidence s\'efface', () => {
    highlightNav('lab');
    expect(getNavHighlight()).toBe('lab');
    highlightNav(null);
    expect(getNavHighlight()).toBeNull();
  });
});
