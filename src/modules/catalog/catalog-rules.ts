import type { CatalogItem, ServiceCategory } from '@/core/pricing/types';

/** Catégories gérées par le formulaire de catalogue (médicaments / examens de laboratoire). */
export type ManagedCategory = Extract<ServiceCategory, 'pharmacy' | 'laboratory'>;
/** Catégories dont le catalogue se gère ici : médicaments, examens, et prestations (actes sans stock). */
export type CatalogCategory = ManagedCategory | 'procedure';

export const CODE_PREFIX: Record<CatalogCategory, string> = { pharmacy: 'PHA', laboratory: 'LAB', procedure: 'SRV' };
export const CODE_PATTERN = /^[A-Z0-9-]{2,20}$/;

export type CatalogProblem = 'codeInvalid' | 'codeTaken' | 'labelLength' | 'labelTaken' | 'priceInvalid';

/** Décimales d'un prix de médicament sur l'API réelle : le prix unitaire est gardé exact (0,0357 $) ; seul le total d'une ligne est arrondi au cent. */
export const PRICE_DECIMALS_FINE = 4;

/**
 * « 12,5 » ou « 12.50 » → montant décimal ; null si illisible, nul, négatif ou avec plus de `decimals` décimales (2 par défaut).
 * Le bruit de calcul des tableurs est effacé : « 0.07000000000000001 » se lit 0,07.
 */
export function parsePrice(text: string, decimals = 2): number | null {
  const clean = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Math.round(Number(clean) * 1e8) / 1e8;
  if (!(n > 0)) return null;
  const frac = n.toFixed(8).replace(/0+$/, '').split('.')[1] ?? '';
  return frac.length <= decimals ? n : null;
}

/** Prix exact d'un article en centièmes d'unité mineure (0,0357 $ → 357) ; sans prix fin : le prix en cents × 100. */
export const fineOf = (i: Pick<CatalogItem, 'price' | 'priceFine'>): number => i.priceFine ?? i.price.minor * 100;
/** Montant décimal exact d'un article (0,0357). */
export const amountOf = (i: Pick<CatalogItem, 'price' | 'priceFine'>): number => fineOf(i) / 10000;
/** Montant décimal → prix fin (0,0357 → 357). */
export const toFine = (amount: number): number => Math.round(amount * 10000);
/** Vrai si le prix n'est pas un nombre entier de cents (il faut alors l'afficher avec plus de 2 décimales). */
export const isFinePrice = (i: Pick<CatalogItem, 'price' | 'priceFine'>): boolean => fineOf(i) % 100 !== 0;

/** « 0,0357 » · « 0,07 » · « 50,00 » : au moins 2 décimales, jusqu'à 4 si le prix en a besoin (virgule décimale). */
export function formatAmount(n: number): string {
  let s = n.toFixed(4);
  while (s.endsWith('0') && /\.\d{3,}$/.test(s)) s = s.slice(0, -1);
  return s.replace('.', ',');
}

/** Valeur du filtre « sans unité ». */
export const NO_UNIT = '__none__';

/** Filtres de la liste des médicaments : famille et unité (vide = tout). Une unité dérivée se filtre par son propre nom. */
export function matchesPharmacyFilter(i: Pick<CatalogItem, 'nature' | 'unit'>, f: { nature: string; unit: string }): boolean {
  if (f.nature && i.nature !== f.nature) return false;
  if (f.unit === NO_UNIT) return !i.unit;
  return !f.unit || i.unit === f.unit;
}

/** Unités présentes dans la liste (sans doublon, triées), pour le filtre. */
export function unitOptions(items: readonly Pick<CatalogItem, 'unit'>[]): string[] {
  return [...new Set(items.map((i) => i.unit ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Prochain code libre : PHA-001, PHA-002… (ignore les codes de forme différente). */
export function suggestCode(category: CatalogCategory, existing: ReadonlyArray<Pick<CatalogItem, 'code'>>): string {
  const prefix = CODE_PREFIX[category];
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  const max = existing.reduce((m, i) => Math.max(m, Number(re.exec(i.code)?.[1] ?? 0)), 0);
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

/** Clé de comparaison d'une désignation : sans accents, sans casse, espaces réduits (« Paracétamol » = « paracetamol »). */
export const labelKey = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
/** Recherche tolérante : sans accents ni casse, sur un ou plusieurs champs. Une recherche vide retient tout. */
export const matchesQuery = (query: string, ...fields: ReadonlyArray<string | null | undefined>): boolean => {
  const q = labelKey(query);
  return q === '' || fields.some((f) => labelKey(f ?? '').includes(q));
};
const norm = labelKey;

/** Contrôles d'une saisie ; `selfId` exclut la ligne en cours de modification. */
export function checkCatalogDraft(
  draft: { code: string; label: string; price: string; category: CatalogCategory },
  existing: ReadonlyArray<Pick<CatalogItem, 'id' | 'code' | 'label' | 'category'>>,
  selfId?: string,
  priceDecimals = 2,
): CatalogProblem[] {
  const others = existing.filter((i) => i.id !== selfId);
  const problems: CatalogProblem[] = [];
  const code = draft.code.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) problems.push('codeInvalid');
  else if (others.some((i) => i.code.toUpperCase() === code)) problems.push('codeTaken');
  const label = draft.label.trim();
  if (label.length < 2 || label.length > 120) problems.push('labelLength');
  else if (others.some((i) => i.category === draft.category && norm(i.label) === norm(label))) problems.push('labelTaken');
  if (parsePrice(draft.price, priceDecimals) === null) problems.push('priceInvalid');
  return problems;
}
