import type { CatalogItem, ServiceCategory } from '@/core/pricing/types';
import { CODE_PATTERN, labelKey } from '../catalog/catalog-rules';
import type { AgeGroup } from './price-grid';

/**
 * Importation d'un tarif depuis un tableau (feuille Excel déjà lue). Tout est analysé AVANT d'écrire.
 * Une ligne = un prix. Une prestation qui a plusieurs prix (selon la catégorie du patient, l'âge ou la période) occupe plusieurs lignes :
 * la ligne sans catégorie ni âge est le TARIF DE RÉFÉRENCE (catalogue), les autres sont des règles de la grille.
 */

export type TariffProblem =
  | 'itemMissing' | 'codeInvalid' | 'codeTaken' | 'codeMismatch' | 'labelLength' | 'priceRequired' | 'priceInvalid'
  | 'familyUnknown' | 'familyRequired' | 'categoryUnknown' | 'ageInvalid' | 'dateInvalid' | 'periodInvalid' | 'duplicateInFile';
export type TariffWarning = 'subCent' | 'noReferencePrice';
export type TariffFatal = 'missingColumns' | 'empty' | 'tooMany';

export interface TariffItemRow {
  row: number;
  action: 'create' | 'update' | 'unchanged';
  id?: string;
  code: string;
  label: string;
  category: ServiceCategory;
  /** Unités mineures. */
  price: number;
  unit?: string;
  previousPrice?: number;
}
export interface TariffRuleRow {
  row: number;
  itemCode: string;
  itemLabel: string;
  categoryId?: string;
  categoryLabel?: string;
  age?: AgeGroup;
  price: number;
  validFrom: string;
  validTo?: string;
}
export interface TariffPlan {
  items: TariffItemRow[];
  rules: TariffRuleRow[];
  errors: { row: number; problem: TariffProblem; value?: string }[];
  warnings: { row: number; kind: TariffWarning; value?: string }[];
  fatal?: TariffFatal;
}

export const MAX_TARIFF_ROWS = 2000;

type Existing = Pick<CatalogItem, 'id' | 'code' | 'label' | 'category' | 'price'>;

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HEADERS = {
  code: ['code', 'reference', 'ref'],
  label: ['designation', 'prestation', 'acte', 'examen', 'medicament', 'produit', 'libelle', 'nom', 'name', 'label', 'intitule', 'denomination'],
  family: ['famille', 'typedeprestation', 'categoriedeprestation', 'rubrique', 'type'],
  price: ['prix', 'tarif', 'pu', 'prixunitaire', 'price', 'unitprice'],
  patientCategory: ['categoriepatient', 'categoriedupatient', 'categoriedepatient', 'patient', 'cat', 'categoriemalade'],
  age: ['age', 'tranchedage', 'enfantadulte'],
  unit: ['unite', 'unit', 'emballage', 'conditionnement', 'base'],
  from: ['debut', 'datedebut', 'valableapartirdu', 'valabledepuis', 'from', 'depuis'],
  to: ['fin', 'datefin', 'jusquau', 'to', 'valablejusquau'],
} as const;

const FAMILIES: Record<string, ServiceCategory> = {
  consultation: 'consultation', consultations: 'consultation',
  laboratoire: 'laboratory', labo: 'laboratory', examen: 'laboratory', examens: 'laboratory', analyse: 'laboratory', laboratory: 'laboratory',
  medicament: 'pharmacy', medicaments: 'pharmacy', pharmacie: 'pharmacy', produit: 'pharmacy', pharmacy: 'pharmacy',
  hospitalisation: 'hospitalization', hospitalization: 'hospitalization',
  chambre: 'room', room: 'room',
  acte: 'procedure', actes: 'procedure', procedure: 'procedure', soin: 'procedure', kine: 'procedure', kinesitherapie: 'procedure', platre: 'procedure', radiologie: 'procedure', orthese: 'procedure',
  nursing: 'nursing', soinsinfirmiers: 'nursing', soininfirmier: 'nursing', soinsinfirmier: 'nursing', infirmier: 'nursing', actenursing: 'nursing', actesnursing: 'nursing',
  consommable: 'consumable', consommables: 'consumable', consumable: 'consumable',
};
const CODE_PREFIX: Record<ServiceCategory, string> = {
  consultation: 'CONS', laboratory: 'LAB', pharmacy: 'PHA', hospitalization: 'HOSP', room: 'ROOM', procedure: 'SRV', nursing: 'NUR', consumable: 'CSM',
};
const CHILD = new Set(['enfant', 'enfants', 'child', 'children', 'mtoto', 'watoto', 'pediatrie']);
const ADULT = new Set(['adulte', 'adultes', 'adult', 'adults', 'mtumzima', 'watuwazima']);

/** « 12,5 » / « 0.008 » → montant décimal ; null si illisible, nul ou négatif. Les fractions de centime sont tolérées (arrondies par l'appelant). */
export function parseLoosePrice(text: string): number | null {
  const clean = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return n > 0 ? n : null;
}

/** Prix décimal → unités mineures (centimes), jamais moins de 1 ; `subCent` si l'arrondi a changé la valeur. */
export function toMinorUnits(price: number): { minor: number; subCent: boolean } {
  const exact = Math.round(price * 100 * 1e6) / 1e6;
  const minor = Math.max(1, Math.round(exact));
  return { minor, subCent: Math.abs(exact - minor) > 1e-6 };
}

/** AAAA-MM-JJ ou JJ/MM/AAAA → AAAA-MM-JJ ; null si illisible. */
export function parseDay(text: string): string | null {
  const t = text.trim();
  let y: string; let m: string; let d: string;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (iso) [, y, m, d] = iso as unknown as string[];
  else if (fr) [, d, m, y] = fr as unknown as string[];
  else return null;
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (dt.getUTCFullYear() !== Number(y) || dt.getUTCMonth() !== Number(m) - 1 || dt.getUTCDate() !== Number(d)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export interface TariffOptions {
  /** Famille appliquée aux lignes dont la colonne « Famille » est absente ou vide. */
  defaultFamily?: ServiceCategory;
  /** Catégories de patients connues (libellé ou identifiant). */
  patientCategories: readonly { id: string; label: string }[];
  /** Début de validité par défaut (jour de l'import). */
  today: string;
}

export function planTariffImport(table: readonly (readonly string[])[], existing: readonly Existing[], opts: TariffOptions): TariffPlan {
  const empty = (fatal: TariffFatal): TariffPlan => ({ items: [], rules: [], errors: [], warnings: [], fatal });
  const [head, ...body] = table;
  if (!head) return empty('empty');
  const col = (names: readonly string[]): number => head.findIndex((h) => (names as readonly string[]).includes(norm(h)));
  const c = {
    code: col(HEADERS.code), label: col(HEADERS.label), family: col(HEADERS.family), price: col(HEADERS.price), pcat: col(HEADERS.patientCategory),
    age: col(HEADERS.age), unit: col(HEADERS.unit), from: col(HEADERS.from), to: col(HEADERS.to),
  };
  if (c.label < 0 || c.price < 0) return empty('missingColumns');
  const data = body.map((cells, i) => ({ row: i + 2, cells })).filter((r) => r.cells.some((x) => x.trim() !== ''));
  if (data.length === 0) return empty('empty');
  if (data.length > MAX_TARIFF_ROWS) return empty('tooMany');

  const catByKey = new Map<string, { id: string; label: string }>();
  for (const cat of opts.patientCategories) { catByKey.set(labelKey(cat.label), cat); catByKey.set(labelKey(cat.id), cat); }
  const byCode = new Map(existing.map((i) => [i.code.toUpperCase(), i]));
  const plan: TariffPlan = { items: [], rules: [], errors: [], warnings: [] };
  // Prestation visée par la ligne : clé = code si fourni, sinon famille + désignation.
  const itemsByKey = new Map<string, TariffItemRow>();
  const referenceSeen = new Set<string>();
  const seenRules = new Set<string>();
  const newCodes = new Set<string>();
  const firstPrice = new Map<string, { price: number; row: number }>();

  const nextCode = (category: ServiceCategory): string => {
    const prefix = CODE_PREFIX[category];
    const re = new RegExp(`^${prefix}-(\\d+)$`);
    const taken = [...existing.map((i) => i.code.toUpperCase()), ...newCodes];
    const max = taken.reduce((m, x) => Math.max(m, Number(re.exec(x)?.[1] ?? 0)), 0);
    return `${prefix}-${String(max + 1).padStart(3, '0')}`;
  };

  for (const { row, cells } of data) {
    const at = (i: number): string => (i >= 0 ? (cells[i] ?? '').trim() : '');
    const err = (problem: TariffProblem, value?: string): void => { plan.errors.push({ row, problem, ...(value !== undefined ? { value } : {}) }); };
    const label = at(c.label).replace(/\s+/g, ' ');
    const codeText = at(c.code).toUpperCase();
    if (!label) { err('itemMissing', codeText); continue; }
    if (label.length < 2 || label.length > 120) { err('labelLength', label); continue; }
    if (codeText && !CODE_PATTERN.test(codeText)) { err('codeInvalid', codeText); continue; }

    let category: ServiceCategory | undefined;
    const famText = at(c.family);
    if (famText) {
      category = FAMILIES[norm(famText)];
      if (!category) { err('familyUnknown', famText); continue; }
    } else category = opts.defaultFamily;
    const found: Existing | undefined = codeText ? byCode.get(codeText) : undefined;
    if (!category && found) category = found.category;
    if (!category) { err('familyRequired', label); continue; }

    const priceText = at(c.price);
    if (!priceText) { err('priceRequired', label); continue; }
    const decimal = parseLoosePrice(priceText);
    if (decimal === null) { err('priceInvalid', priceText); continue; }
    const { minor, subCent } = toMinorUnits(decimal);

    let categoryId: string | undefined;
    let categoryLabel: string | undefined;
    const pcatText = at(c.pcat);
    if (pcatText) {
      const cat = catByKey.get(labelKey(pcatText));
      if (!cat) { err('categoryUnknown', pcatText); continue; }
      categoryId = cat.id; categoryLabel = cat.label;
    }
    let age: AgeGroup | undefined;
    const ageText = at(c.age);
    if (ageText) {
      const k = norm(ageText);
      if (CHILD.has(k)) age = 'child';
      else if (ADULT.has(k)) age = 'adult';
      else { err('ageInvalid', ageText); continue; }
    }
    const fromText = at(c.from);
    const toText = at(c.to);
    const validFrom = fromText ? parseDay(fromText) : opts.today;
    const validTo = toText ? parseDay(toText) : undefined;
    if (validFrom === null) { err('dateInvalid', fromText); continue; }
    if (validTo === null) { err('dateInvalid', toText); continue; }
    if (validTo !== undefined && validTo < validFrom) { err('periodInvalid', `${validFrom} → ${validTo}`); continue; }

    // Prestation : retrouvée par code, sinon par (famille, désignation) dans le catalogue, sinon créée.
    const key = codeText || `${category}|${labelKey(label)}`;
    let item = itemsByKey.get(key);
    if (!item) {
      const match: Existing | undefined = found ?? existing.find((i) => i.category === category && labelKey(i.label) === labelKey(label));
      if (codeText && !found && existing.some((i) => i.category === category && labelKey(i.label) === labelKey(label))) { err('codeMismatch', codeText); continue; }
      if (found && found.category !== category) { err('codeTaken', codeText); continue; }
      if (match) {
        item = { row, action: 'unchanged', id: match.id, code: match.code, label: match.label, category: match.category, price: match.price.minor, previousPrice: match.price.minor };
      } else {
        const code = codeText || nextCode(category);
        if (newCodes.has(code) || byCode.has(code)) { err('codeTaken', code); continue; }
        newCodes.add(code);
        item = { row, action: 'create', code, label, category, price: minor };
      }
      itemsByKey.set(key, item);
      plan.items.push(item);
    }
    const unit = at(c.unit);
    if (unit && !item.unit) item.unit = unit;
    if (!firstPrice.has(key)) firstPrice.set(key, { price: minor, row });
    if (subCent) plan.warnings.push({ row, kind: 'subCent', value: priceText });

    if (!categoryId && !age) {
      // Tarif de référence : un seul par prestation et par date de début.
      const refKey = `${key}|${validFrom}|${validTo ?? ''}`;
      if (referenceSeen.has(refKey)) { err('duplicateInFile', label); continue; }
      referenceSeen.add(refKey);
      if (item.action === 'create') item.price = minor;
      else if (item.previousPrice !== undefined) { item.price = minor; item.action = minor === item.previousPrice ? 'unchanged' : 'update'; }
      (item as TariffItemRow & { hasReference?: boolean }).hasReference = true;
    } else {
      const ruleKey = `${key}|${categoryId ?? ''}|${age ?? ''}|${validFrom}`;
      if (seenRules.has(ruleKey)) { err('duplicateInFile', label); continue; }
      seenRules.add(ruleKey);
      plan.rules.push({ row, itemCode: item.code, itemLabel: item.label, price: minor, validFrom, ...(categoryId ? { categoryId } : {}), ...(categoryLabel ? { categoryLabel } : {}), ...(age ? { age } : {}), ...(validTo ? { validTo } : {}) });
    }
  }

  // Prestation créée sans ligne de référence : le premier prix du fichier sert de référence, et on le signale.
  for (const [key, item] of itemsByKey) {
    const flagged = item as TariffItemRow & { hasReference?: boolean };
    if (item.action === 'create' && !flagged.hasReference) {
      const first = firstPrice.get(key);
      if (first) item.price = first.price;
      plan.warnings.push({ row: item.row, kind: 'noReferencePrice', value: item.label });
    }
    delete flagged.hasReference;
  }
  return plan;
}
