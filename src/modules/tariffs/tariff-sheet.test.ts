import { describe, expect, it } from 'vitest';
import { money } from '@/core/money/money';
import type { CatalogItem } from '@/core/pricing/types';
import { parseDay, parseLoosePrice, planTariffImport, toMinorUnits } from './tariff-sheet';

const cats = [{ id: 'CAT_B', label: 'Cat. B' }, { id: 'CAT_D', label: 'Cat. D' }];
const opts = { patientCategories: cats, today: '2026-12-18' };
const exist: CatalogItem[] = [{ id: 'i-1', code: 'LAB-001', label: 'Glycémie', category: 'laboratory', price: money(800, 'USD'), active: true }];
const HEAD = ['Code', 'Désignation', 'Famille', 'Prix', 'Catégorie patient', 'Âge', 'Unité', 'Début'];

describe('lecture des montants et dates', () => {
  it('virgule, fractions de centime, refus des valeurs illisibles', () => {
    expect(parseLoosePrice('12,5')).toBe(12.5);
    expect(parseLoosePrice('0.008')).toBe(0.008);
    expect(parseLoosePrice('0')).toBeNull();
    expect(parseLoosePrice('-3')).toBeNull();
    expect(parseLoosePrice('abc')).toBeNull();
    expect(toMinorUnits(15)).toEqual({ minor: 1500, subCent: false });
    expect(toMinorUnits(0.008)).toEqual({ minor: 1, subCent: true });
    expect(toMinorUnits(0.014)).toEqual({ minor: 1, subCent: true });
    expect(toMinorUnits(2.8)).toEqual({ minor: 280, subCent: false });
  });
  it('dates ISO et JJ/MM/AAAA', () => {
    expect(parseDay('2023-06-28')).toBe('2023-06-28');
    expect(parseDay('28/06/2023')).toBe('2023-06-28');
    expect(parseDay('31/02/2023')).toBeNull();
    expect(parseDay('hier')).toBeNull();
  });
});

describe('plan d\'importation d\'un tarif', () => {
  it('crée les prestations, met à jour un prix, et sépare tarif de référence et règles de la grille', () => {
    const plan = planTariffImport([
      HEAD,
      ['', 'Hospitalisation / jour', 'Hospitalisation', '2', 'Cat. B', '', 'jour', ''],
      ['', 'Hospitalisation / jour', 'Hospitalisation', '3,5', 'Cat. D', '', 'jour', ''],
      ['', 'Hospitalisation / jour', 'Hospitalisation', '4', '', '', 'jour', ''],
      ['LAB-001', 'Glycémie', 'Laboratoire', '6', '', '', '', ''],
      ['', 'Corset', 'Acte', '12', '', 'Enfant', 'séance', '28/06/2023'],
      ['', 'Corset', 'Acte', '50', '', 'Adulte', 'séance', '28/06/2023'],
    ], exist, opts);
    expect(plan.errors).toEqual([]);
    const hosp = plan.items.find((i) => i.label === 'Hospitalisation / jour')!;
    expect(hosp).toMatchObject({ action: 'create', category: 'hospitalization', price: 400, unit: 'jour', code: 'HOSP-001' });
    expect(plan.items.find((i) => i.code === 'LAB-001')).toMatchObject({ action: 'update', price: 600, previousPrice: 800 });
    expect(plan.rules.filter((r) => r.itemCode === 'HOSP-001').map((r) => [r.categoryId, r.price])).toEqual([['CAT_B', 200], ['CAT_D', 350]]);
    const corset = plan.items.find((i) => i.label === 'Corset')!;
    expect(plan.rules.filter((r) => r.itemCode === corset.code).map((r) => [r.age, r.price, r.validFrom])).toEqual([['child', 1200, '2023-06-28'], ['adult', 5000, '2023-06-28']]);
    // Corset n'a aucune ligne de référence : premier prix du fichier + avertissement.
    expect(corset.price).toBe(1200);
    expect(plan.warnings.some((w) => w.kind === 'noReferencePrice' && w.value === 'Corset')).toBe(true);
  });

  it('reconnaît les familles courantes, dont « Soins infirmiers »', () => {
    const plan = planTariffImport([HEAD, ['', 'Pansement', 'Soins infirmiers', '2', '', '', 'jour', ''], ['', 'Injection', 'Soin infirmier', '5', '', '', '', ''], ['', 'Chambre A', 'Chambre', '9', '', '', '', '']], [], opts);
    expect(plan.errors).toEqual([]);
    expect(plan.items.map((i) => i.category)).toEqual(['nursing', 'nursing', 'room']);
  });

  it('signale les fractions de centime au lieu de les cacher', () => {
    const plan = planTariffImport([HEAD, ['', 'Dexaméthasone 5mg', 'Médicament', '0,008', '', '', 'comprimé', '']], [], opts);
    expect(plan.errors).toEqual([]);
    expect(plan.items[0]).toMatchObject({ category: 'pharmacy', price: 1, unit: 'comprimé' });
    expect(plan.warnings).toContainEqual({ row: 2, kind: 'subCent', value: '0,008' });
  });

  it('erreurs précises par ligne : catégorie inconnue, âge, date, famille, prix, doublon', () => {
    const plan = planTariffImport([
      HEAD,
      ['', 'A1', 'Acte', '5', 'Cat. Z', '', '', ''],
      ['', 'A2', 'Acte', '5', '', 'vieux', '', ''],
      ['', 'A3', 'Acte', '5', '', '', '', '32/13/2024'],
      ['', 'A4', 'Machin', '5', '', '', '', ''],
      ['', 'A5', 'Acte', 'cinq', '', '', '', ''],
      ['', 'A6', 'Acte', '5', '', '', '', ''],
      ['', 'A6', 'Acte', '6', '', '', '', ''],
      ['', 'A7', '', '5', '', '', '', ''],
    ], [], opts);
    expect(plan.errors.map((e) => [e.row, e.problem])).toEqual([
      [2, 'categoryUnknown'], [3, 'ageInvalid'], [4, 'dateInvalid'], [5, 'familyUnknown'], [6, 'priceInvalid'], [8, 'duplicateInFile'], [9, 'familyRequired'],
    ]);
  });

  it('famille par défaut pour un fichier sans colonne « Famille » ; colonnes minimales exigées', () => {
    const plan = planTariffImport([['Désignation', 'Prix'], ['Widal', '4'], ['Hémogramme', '15']], [], { ...opts, defaultFamily: 'laboratory' });
    expect(plan.errors).toEqual([]);
    expect(plan.items.map((i) => [i.code, i.category, i.price])).toEqual([['LAB-001', 'laboratory', 400], ['LAB-002', 'laboratory', 1500]]);
    expect(planTariffImport([['Truc', 'Autre']], [], opts).fatal).toBe('missingColumns');
    expect(planTariffImport([HEAD], [], opts).fatal).toBe('empty');
  });

  it('un code existant d\'une autre famille est refusé ; une désignation connue sous un autre code aussi', () => {
    const plan = planTariffImport([HEAD, ['LAB-001', 'Glycémie', 'Acte', '6', '', '', '', ''], ['LAB-999', 'Glycémie', 'Laboratoire', '6', '', '', '', '']], exist, opts);
    expect(plan.errors.map((e) => e.problem)).toEqual(['codeTaken', 'codeMismatch']);
  });
});
