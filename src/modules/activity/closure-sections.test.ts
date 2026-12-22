import { describe, expect, it } from 'vitest';
import { normalizeClosure } from './closure-normalize';
import { closureSections, pendingExpensesOf, SECTION_IDS, type SectionLabels } from './closure-sections';
import { resolveTemplate } from './closure-template';

const labels = {
  indicator: 'I', value: 'V', invoiced: 'F', collected: 'E', expenses: 'D', net: 'R', none: 'Rien', unreadable: 'Illisible', patientRows: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
  category: 'C', amount: 'M', total: 'TOTAL', supplyRows: ['1', '2', '3', '4', '5'], motif: 'Mo', worth: 'Va', withoutPrice: () => '', money: (m: number, c: string) => `${m} ${c}`, stockCurrency: 'USD', number: (n: number) => String(n),
  movement: { empty: 'Aucun mouvement' }, result: { empty: 'Aucun résultat', basis: 'Base', currency: (c: string) => c, headers: [], none: 'NR', grandTotal: 'TG', money: (m: number, c: string) => `${m} ${c}` },
} as unknown as SectionLabels;
const title = (id: string): string => `T-${id}`;
const grand = { invoiced: 10, collected: 8, expenses: 3, net: 5 };
const closure = (sections: Record<string, { v: number; data: unknown }>) => ({ sections });

describe('modèle de présentation (propre à l\'entreprise)', () => {
  it('sans réglage : toutes les parties, dans l\'ordre du produit', () => {
    expect(resolveTemplate(null, SECTION_IDS).sections.map((s) => [s.id, s.enabled])).toEqual(SECTION_IDS.map((id) => [id, true]));
  });
  it('un réglage existant est respecté ; une partie ajoutée par une mise à jour arrive à la fin, MASQUÉE et signalée', () => {
    const stored = { version: 1, sections: [{ id: 'resultByService', enabled: true, title: '  Notre résultat  ' }, { id: 'supply', enabled: false }, { id: 'ancienne-partie-retiree', enabled: true }, { id: 'supply', enabled: true }] };
    const t = resolveTemplate(stored, ['supply', 'resultByService', 'nouveauRapport']);
    expect(t.sections).toEqual([{ id: 'resultByService', enabled: true, title: 'Notre résultat' }, { id: 'supply', enabled: false }, { id: 'nouveauRapport', enabled: false, isNew: true }]);
  });
  it('un réglage illisible retombe sur le modèle par défaut, sans erreur', () => {
    for (const bad of [undefined, 'texte', 42, { sections: 'x' }, { sections: [null, 3] }]) expect(() => resolveTemplate(bad, SECTION_IDS)).not.toThrow();
    expect(resolveTemplate({ sections: 'x' }, SECTION_IDS).sections).toHaveLength(SECTION_IDS.length);
  });
});

describe('affichage d\'une clôture selon le modèle', () => {
  const c = closure({ keyFigures: { v: 1, data: [{ currency: 'USD', grand }] }, supply: { v: 1, data: { created: 2, received: 1, receivedAmount: 500, rejected: 0, cancelled: 0 } } });
  it('suit l\'ordre et les titres de l\'entreprise, ignore les parties masquées', () => {
    const tpl = { sections: [{ id: 'supply', enabled: true, title: 'Nos achats' }, { id: 'keyFigures', enabled: true }, { id: 'consumption', enabled: false }] };
    const blocks = closureSections(c, tpl, title, labels);
    expect(blocks.map((b) => b.heading)).toEqual(['Nos achats', 'T-keyFigures (USD)']);
    expect(blocks[1]?.rows[3]).toEqual(['R', '5 USD']);
  });
  it('une partie absente d\'une ancienne clôture est ignorée (aucune erreur), une partie plus récente que le produit est signalée', () => {
    const tpl = resolveTemplate(null, SECTION_IDS);
    expect(closureSections(c, tpl, title, labels).map((b) => b.heading)).toEqual(['T-keyFigures (USD)', 'T-supply']);
    const future = closureSections(closure({ supply: { v: 9, data: {} } }), tpl, title, labels);
    expect(future).toHaveLength(1);
    expect(future[0]).toMatchObject({ heading: 'T-supply', empty: 'Illisible' });
  });
  it('des données abîmées n\'empêchent pas d\'afficher le reste', () => {
    const broken = closure({ keyFigures: { v: 1, data: 'n\'importe quoi' }, movementsDetail: { v: 1, data: null }, supply: { v: 1, data: { created: 1 } } });
    const blocks = closureSections(broken, resolveTemplate(null, SECTION_IDS), title, labels);
    expect(blocks.find((b) => b.heading === 'T-supply')?.rows[0]).toEqual(['1', '1']);
    expect(blocks.find((b) => b.heading === 'T-movementsDetail')).toMatchObject({ empty: 'Illisible' });
  });
});

describe('observations libres', () => {
  const tpl = resolveTemplate(null, SECTION_IDS);
  it('le texte saisi à la clôture est figé et affiché ; sans texte, la partie n\'apparaît pas', () => {
    const withText = closureSections(closure({ observations: { v: 1, data: { text: 'Grève de 2 jours' } } }), tpl, title, labels);
    expect(withText).toHaveLength(1);
    expect(withText[0]).toMatchObject({ heading: 'T-observations', text: 'Grève de 2 jours' });
    expect(closureSections(closure({ observations: { v: 1, data: { text: '' } } }), tpl, title, labels)).toEqual([]);
  });
});

describe('anciennes clôtures (format v1)', () => {
  const legacy = {
    id: '2026-09', month: '2026-09', closedAt: '2026-10-02T08:00:00.000Z', closedBy: 'Admin', closedById: 'u1', note: 'ok',
    movements: { rows: [], totals: { admissions: 3, discharges: 1, deceased: 0, referrals: 0, againstAdvice: 0, transfersIn: 0, transfersOut: 0, ambulatory: 7 }, byService: [] },
    result: { currencies: [{ currency: 'USD', rows: [], none: grand, grand }], pendingExpenses: 0 },
    summary: { expensesByCategory: [], supply: { created: 1, received: 0, receivedAmount: 0, rejected: 0, cancelled: 0 }, consumption: { count: 0, value: 0, withoutPrice: 0, byMotif: [] } },
  };
  it('sont relues au format courant, sans toucher à l\'enregistrement d\'origine', () => {
    const before = JSON.stringify(legacy);
    const c = normalizeClosure(legacy)!;
    expect(JSON.stringify(legacy)).toBe(before);
    expect(c).toMatchObject({ id: '2026-09', schema: 1, note: 'ok' });
    // « observations » et « maintenance » n'existaient pas à l'époque : une ancienne clôture ne l'a pas, et ce n'est pas une erreur.
    expect(Object.keys(c.sections).sort()).toEqual(SECTION_IDS.filter((id) => id !== 'observations' && id !== 'maintenance').sort());
    expect(c.sections.patientTotals?.data).toMatchObject({ admissions: 3, ambulatory: 7 });
    expect(closureSections(c, resolveTemplate(null, SECTION_IDS), title, labels).length).toBeGreaterThan(0);
  });
  it('une clôture v1 sans synthèse (faite avant elle) s\'affiche sans les parties qui lui manquent', () => {
    const { summary: _s, ...old } = legacy;
    const c = normalizeClosure(old)!;
    expect(Object.keys(c.sections).sort()).toEqual(['keyFigures', 'movementsDetail', 'patientTotals', 'resultByService']);
    expect(pendingExpensesOf(c)).toBe(0);
  });
  it('conserve les parties inconnues d\'un format plus récent et ignore un enregistrement illisible', () => {
    const c = normalizeClosure({ id: '2027-01', month: '2027-01', schema: 3, sections: { futur: { v: 4, data: { x: 1 } }, vide: 'x' } })!;
    expect(c.sections).toEqual({ futur: { v: 4, data: { x: 1 } } });
    expect(c.schema).toBe(3);
    expect(normalizeClosure(null)).toBeNull();
    expect(normalizeClosure({ month: '2027-01' })).toBeNull();
  });
});
