import { money } from '@/core/money/money';
import type { CatalogItem } from '@/core/pricing/types';

/**
 * Grille de tarifs : prix particuliers d'une prestation selon la CATÉGORIE du patient, son ÂGE et la DATE.
 * Le prix du catalogue reste le tarif de référence (repli) : sans règle applicable, rien ne change.
 */
export type AgeGroup = 'child' | 'adult';

export interface PriceRule {
  id: string;
  /** Code de la prestation du catalogue. */
  itemCode: string;
  /** Catégorie de patients visée (absente = toutes). */
  categoryId?: string;
  /** Tranche d'âge visée (absente = tous). */
  age?: AgeGroup;
  /** Prix unitaire en unités mineures de la devise du catalogue. */
  price: number;
  /** Période de validité (AAAA-MM-JJ), fin comprise. Sans fin = jusqu'à nouvel ordre. */
  validFrom: string;
  validTo?: string;
  note?: string;
}

/** Âge à partir duquel un patient est « adulte » (les fichiers du CHP : « 16 ans et + »). */
export const ADULT_AGE = 16;

export interface PriceContext {
  categoryId?: string;
  age?: AgeGroup;
  /** Jour de la prestation (AAAA-MM-JJ). */
  date: string;
}

/** Tranche d'âge à la date donnée ; undefined si la date de naissance est inconnue ou illisible. */
export function ageGroupOf(birthDate: string | undefined, date: string): AgeGroup | undefined {
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate ?? '');
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!b || !d) return undefined;
  let years = Number(d[1]) - Number(b[1]);
  if (Number(d[2]) < Number(b[2]) || (Number(d[2]) === Number(b[2]) && Number(d[3]) < Number(b[3]))) years -= 1;
  if (years < 0) return undefined;
  return years < ADULT_AGE ? 'child' : 'adult';
}

const specificity = (r: PriceRule): number => (r.categoryId ? 2 : 0) + (r.age ? 1 : 0);

/**
 * Règle applicable : valide à la date, compatible avec la catégorie et l'âge du patient. La plus précise l'emporte
 * (catégorie avant âge), puis la plus récente. Un âge inconnu ne satisfait aucune règle qui exige une tranche d'âge.
 */
export function resolveRule(rules: readonly PriceRule[], itemCode: string, ctx: PriceContext): PriceRule | undefined {
  let best: PriceRule | undefined;
  for (const r of rules) {
    if (r.itemCode !== itemCode) continue;
    if (ctx.date < r.validFrom || (r.validTo && ctx.date > r.validTo)) continue;
    if (r.categoryId && r.categoryId !== ctx.categoryId) continue;
    if (r.age && r.age !== ctx.age) continue;
    if (!best || specificity(r) > specificity(best) || (specificity(r) === specificity(best) && r.validFrom > best.validFrom)) best = r;
  }
  return best;
}

/** Prestation avec le prix applicable à ce patient (copie ; le catalogue n'est jamais modifié). */
export function priceItemFor(item: CatalogItem, rules: readonly PriceRule[], ctx: PriceContext): { item: CatalogItem; rule?: PriceRule } {
  const rule = resolveRule(rules, item.code, ctx);
  return rule ? { item: { ...item, price: money(rule.price, item.price.currency) }, rule } : { item };
}
