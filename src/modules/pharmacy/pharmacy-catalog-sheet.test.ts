import { describe, expect, it } from 'vitest';
import { parseFutureDate, planPharmacyImport, unitsText } from './pharmacy-catalog-sheet';

const item = (id: string, code: string, label: string, minor: number, over: Record<string, unknown> = {}) =>
  ({ id, code, label, category: 'pharmacy', active: true, price: { minor, currency: 'USD' }, ...over }) as never;
// Produit principal conditionné (boîte de 100 comprimés) + deux unités dérivées ; un produit simple.
const existing = [
  item('1', 'AMX', 'Amoxicilline 500 mg', 5000, { stock: { itemId: '1', perUnit: 100 }, unit: 'Boîte', baseUnit: 'Comprimé' }),
  item('2', 'AMX-PLAQUET', 'Amoxicilline 500 mg — Plaquette', 600, { stock: { itemId: '1', perUnit: 10 }, unit: 'Plaquette' }),
  item('3', 'AMX-COMPRIME', 'Amoxicilline 500 mg — Comprimé', 70, { stock: { itemId: '1', perUnit: 1 }, unit: 'Comprimé' }),
  item('4', 'PHA-001', 'Paracétamol 500 mg', 300),
];
const H = ['Code', 'Désignation', 'Prix', 'Actif', 'Unité', 'Unité de base', 'Contenu', 'Sous-unité 1', 'Contenu 1', 'Prix 1', 'Sous-unité 2', 'Contenu 2', 'Prix 2'];
const T = (...rows: string[][]): string[][] => [H, ...rows.map((r) => [...r, ...Array(H.length - r.length).fill('')])];

describe('import des médicaments, prix et unités (pharmacie)', () => {
  it('crée un produit simple et un produit multi-unités', () => {
    const p = planPharmacyImport(T(['', 'Ibuprofène 400 mg', '8,5'], ['IBU-100', 'Ibuprofène sirop', '12', 'non', 'Flacon', 'ml', '100', 'Dose', '5', '1,5']), existing);
    expect(p.errors).toEqual([]);
    expect(p.rows.map((r) => [r.action, r.code, r.price, r.active, r.perPack])).toEqual([['create', 'PHA-002', 8.5, true, 1], ['create', 'IBU-100', 12, false, 100]]);
    expect(p.rows[1]!.extras).toEqual([{ label: 'Dose', perUnit: 5, price: 1.5 }]);
    expect(unitsText(p.rows[1]!)).toBe('1 Flacon = 100 ml · Dose ×5');
  });

  it('reconnaît un produit inchangé, y compris ses unités dérivées', () => {
    const p = planPharmacyImport(T(['AMX', 'Amoxicilline 500 mg', '50', '', 'Boîte', 'Comprimé', '100', 'plaquette', '10', '6', 'Comprimé', '1', '0,7']), existing);
    expect(p.errors).toEqual([]);
    expect(p.rows.map((r) => r.action)).toEqual(['unchanged']);
  });

  it('met à jour un prix d\'unité dérivée ou ajoute une unité', () => {
    const price = planPharmacyImport(T(['AMX', '', '50', '', '', '', '', 'Plaquette', '10', '6,5']), existing);
    expect(price.rows[0]!.action).toBe('update');
    const added = planPharmacyImport(T(['AMX', '', '50', '', '', '', '', 'Sachet', '5', '3.5']), existing);
    expect(added.rows[0]!.action).toBe('update');
    expect(added.rows[0]!.extras).toEqual([{ label: 'Sachet', perUnit: 5, price: 3.5 }]);
  });

  it('prix à plus de 2 décimales : refusés en mode local, lus exactement avec 4 décimales (API)', () => {
    const rows = T(['', 'Abaisse langue', '0.014'], ['', 'Novalgine comprimé', '0.0357'], ['', 'Aiguille 21g', '0.07000000000000001']);
    const local = planPharmacyImport(rows, existing);
    expect(local.errors.map((e) => [e.row, e.problem])).toEqual([[2, 'priceInvalid'], [3, 'priceInvalid']]);
    const api = planPharmacyImport(rows, existing, 4);
    expect(api.errors).toEqual([]);
    expect(api.rows.map((r) => r.price)).toEqual([0.014, 0.0357, 0.07]);
  });

  it('un prix fin déjà enregistré est reconnu inchangé, sans arrondi', () => {
    const fine = [item('9', 'NOV', 'Novalgine comprimé', 4, { priceFine: 357 })];
    const same = planPharmacyImport(T(['NOV', 'Novalgine comprimé', '0.0357']), fine, 4);
    expect(same.rows.map((r) => r.action)).toEqual(['unchanged']);
    const changed = planPharmacyImport(T(['NOV', 'Novalgine comprimé', '0.0358']), fine, 4);
    expect(changed.rows.map((r) => [r.action, r.previous?.price, r.price])).toEqual([['update', 0.0357, 0.0358]]);
  });

  it('une cellule de conditionnement vide conserve celui du produit', () => {
    const p = planPharmacyImport(T(['AMX', '', '55']), existing);
    expect(p.rows[0]).toMatchObject({ action: 'update', perPack: 100, unit: 'Boîte', baseUnit: 'Comprimé', price: 55 });
  });

  it('retrouve un produit par sa désignation sans code, accents et casse ignorés', () => {
    const p = planPharmacyImport(T(['', 'PARACETAMOL 500 MG', '3,5']), existing);
    expect(p.rows.map((r) => [r.action, r.code, r.price])).toEqual([['update', 'PHA-001', 3.5]]);
  });

  it('signale chaque erreur avec son numéro de ligne Excel', () => {
    const p = planPharmacyImport(T(
      ['a b', 'Code invalide', '5'],                                                           // 2
      ['AMX-PLAQUET', 'Autre', '5'],                                                           // 3 : code d'une unité dérivée
      ['', 'X', '5'],                                                                          // 4
      ['', 'Sans prix', ''],                                                                   // 5
      ['', 'Prix faux', 'abc'],                                                                // 6
      ['', 'Actif faux', '5', 'peut-être'],                                                    // 7
      ['', 'Contenu faux', '5', '', 'Boîte', 'Comprimé', '0,5'],                               // 8
      ['', 'Sans libellés', '5', '', '', '', '10'],                                            // 9
      ['', 'Libellés égaux', '5', '', 'Boîte', 'boîte', '10'],                                 // 10
      ['', 'Sous-unité trop grande', '5', '', 'Boîte', 'Comprimé', '10', 'Gros', '10', '1'],   // 11
      ['', 'Sous-unité sans prix', '5', '', 'Boîte', 'Comprimé', '10', 'Demi', '5', ''],       // 12
      ['', 'Sous-unités en double', '5', '', 'Boîte', 'Comprimé', '10', 'Demi', '5', '1', 'demi', '2', '1'], // 13
      ['', 'Sous-unité sans boîte', '5', '', '', '', '', 'Demi', '1', '1'],                    // 14
      ['XYZ', 'Paracétamol 500 mg', '5'],                                                      // 15 : désignation déjà sous un autre code
    ), existing);
    expect(p.errors.map((e) => [e.row, e.problem])).toEqual([
      [2, 'codeInvalid'], [3, 'codeTaken'], [4, 'labelLength'], [5, 'priceRequired'], [6, 'priceInvalid'], [7, 'activeInvalid'], [8, 'perPackInvalid'],
      [9, 'packagingLabelsRequired'], [10, 'packagingLabelsDifferent'], [11, 'extraInvalid'], [12, 'extraPriceInvalid'], [13, 'extraDuplicate'],
      [14, 'extrasNeedPackaging'], [15, 'codeMismatch'],
    ]);
    expect(p.rows.length).toBe(0);
  });

  it('refuse les doublons dans le fichier', () => {
    const p = planPharmacyImport(T(['', 'Nouveau', '5'], ['', 'NOUVEAU', '6'], ['PHA-001', '', '4'], ['', 'Paracétamol 500 mg', '4']), existing);
    expect(p.errors.map((e) => [e.row, e.problem])).toEqual([[3, 'duplicateInFile'], [5, 'duplicateInFile']]);
  });

  it('erreurs globales : colonnes manquantes, fichier vide, trop de lignes', () => {
    expect(planPharmacyImport([['Foo', 'Bar']], existing).fatal).toBe('missingColumns');
    expect(planPharmacyImport([['Code', 'Prix']], existing).fatal).toBe('empty');
    expect(planPharmacyImport([], existing).fatal).toBe('empty');
    expect(planPharmacyImport([['Désignation', 'Prix'], ...Array.from({ length: 501 }, (_, i) => [`P ${i}`, '1'])], existing).fatal).toBe('tooMany');
  });

  it('fichier de terrain : colonnes Famille et Unité (écritures variées, ligne sans unité)', () => {
    const file = [
      ['Code', 'Désignation', 'Famille', 'Prix', 'Catégorie patient', 'Âge', 'Unité', 'Début', 'Fin'],
      ['', 'Acide folique 5mg', 'Médicament', '0.015', '', '', 'ces', '', ''],
      ['', 'Aminophiline 100mg', 'Médicament', '0.009', '', '', 'cés', '', ''],
      ['', 'Aiguille 21g', 'Consommable', '0.07', '', '', 'pièce', '', ''],
      ['', 'Adrénaline', 'Médicament', '0.15', '', '', 'Amp', '', ''],
      ['', 'Albendazol', 'Médicament', '0.2', '', '', '', '', ''],
      ['', 'Gants stériles', 'Dispositif médical', '0.5', '', '', 'amp', '', ''],
    ];
    const p = planPharmacyImport(file, existing, 4);
    expect(p.errors).toEqual([]);
    expect(p.rows.map((r) => [r.label, r.unit, r.nature])).toEqual([
      ['Acide folique 5mg', 'Comprimé', 'medication'], ['Aminophiline 100mg', 'Comprimé', 'medication'], ['Aiguille 21g', 'Pièce', 'consumable'],
      ['Adrénaline', 'Ampoule', 'medication'], ['Albendazol', '', 'medication'], ['Gants stériles', 'Ampoule', 'medical_device'],
    ]);
    // « Catégorie patient » n'est PAS la famille du produit.
    expect(planPharmacyImport([['Désignation', 'Prix', 'Catégorie patient'], ['Zinc', '1', 'Enfant']], existing).rows[0]!.nature).toBe('medication');
  });

  it('une famille inconnue refuse la ligne ; sans colonne Famille, médicament ; produit existant : famille inchangée', () => {
    const bad = planPharmacyImport([['Désignation', 'Prix', 'Famille'], ['Savon', '1', 'Cosmétique']], existing);
    expect(bad.errors).toEqual([{ row: 2, problem: 'natureInvalid', value: 'Cosmétique' }]);
    expect(planPharmacyImport([['Désignation', 'Prix'], ['Savon', '1']], existing).rows[0]!.nature).toBe('medication');
    const upd = planPharmacyImport([['Code', 'Prix'], ['PHA-001', '4']], existing).rows[0]!;
    expect(upd.action).toBe('update');
    expect(upd.nature).toBeUndefined();
  });

  it('une unité écrite autrement que celle du catalogue reste reconnue comme la même', () => {
    const p = planPharmacyImport([['Code', 'Prix', 'Unité', 'Unité de base', 'Contenu'], ['AMX', '50', 'boite', 'cés', '100']], existing);
    expect(p.errors).toEqual([]);
    expect(p.rows.map((r) => [r.action, r.unit, r.baseUnit])).toEqual([['unchanged', 'Boîte', 'Comprimé']]);
  });

  it('stock initial : quantité en unité principale, coût et péremption, seulement avec le serveur', () => {
    const file = [
      ['Code', 'Désignation', 'Prix', 'Unité', 'Unité de base', 'Contenu', 'Quantité', 'Coût d\'achat', 'Péremption'],
      ['', 'Zinc sirop', '4.05', 'flacon', '', '', '20', '2,5', '31/12/2099'],
      ['AMX', 'Amoxicilline 500 mg', '50', 'boîte', 'comprimé', '100', '3', '', '2099-06-30'],
      ['', 'Gants', '0.5', 'pièce', '', '', '', '', ''],
    ];
    const p = planPharmacyImport(file, existing, 4, true);
    expect(p.errors).toEqual([]);
    expect(p.rows.map((r) => r.stock)).toEqual([{ quantity: 20, unitCost: 2.5, expiresAt: '2099-12-31' }, { quantity: 3, expiresAt: '2099-06-30' }, undefined]);
    // produit existant inchangé mais avec une quantité : la ligne reste « inchangée » et porte quand même son entrée de stock
    expect(p.rows[1]!.action).toBe('unchanged');
    // mode démo local : le stock initial est refusé clairement, jamais ignoré en silence
    const local = planPharmacyImport(file, existing, 2, false);
    expect(local.errors.map((e) => [e.row, e.problem])).toEqual([[2, 'stockNeedsServer'], [3, 'stockNeedsServer']]);
  });

  it('stock initial : chaque erreur est signalée avec sa ligne', () => {
    const H2 = ['Désignation', 'Prix', 'Quantité', 'Coût d\'achat', 'Péremption', 'Actif'];
    const p = planPharmacyImport([H2,
      ['A produit', '1', '0', '', '', ''],
      ['B produit', '1', '2.5', '', '', ''],
      ['C produit', '1', '1', 'abc', '', ''],
      ['D produit', '1', '1', '', '2020-01-01', ''],
      ['E produit', '1', '1', '', '31/02/2099', ''],
      ['F produit', '1', '', '3', '', ''],
      ['G produit', '1', '1', '', '', 'non'],
      ['H produit', '1', '20000000', '', '', ''],
    ], [], 4, true);
    expect(p.errors.map((e) => [e.row, e.problem])).toEqual([[2, 'quantityInvalid'], [3, 'quantityInvalid'], [4, 'costInvalid'], [5, 'expiryInvalid'], [6, 'expiryInvalid'], [7, 'quantityRequired'], [8, 'quantityInactive'], [9, 'quantityInvalid']]);
  });

  it('dates de péremption : ISO, JJ/MM/AAAA, numéro de série Excel ; passées ou impossibles refusées', () => {
    const today = new Date(2026, 11, 26);
    expect(parseFutureDate('2027-03-05', today)).toBe('2027-03-05');
    expect(parseFutureDate('5/3/2027', today)).toBe('2027-03-05');
    expect(parseFutureDate('05-03-2027', today)).toBe('2027-03-05');
    expect(parseFutureDate('2026-12-26', today)).toBe('2026-12-26');
    expect(parseFutureDate('2026-12-25', today)).toBeNull();
    expect(parseFutureDate('31/04/2027', today)).toBeNull();
    expect(parseFutureDate('46752', today)).toBe('2027-12-31');
    expect(parseFutureDate('demain', today)).toBeNull();
  });
});
