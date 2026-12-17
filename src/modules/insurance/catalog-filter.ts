import type { CatalogItem, ServiceCategory } from '@/core/pricing/types';
import { matchesQuery } from '../catalog/catalog-rules';
import type { PriceRule } from '../tariffs/price-grid';

export type StatusFilter = 'all' | 'active' | 'inactive';

/** Prestations du catalogue : recherche (code ou désignation), famille, état ; triées par désignation. */
export function filterCatalog(items: readonly CatalogItem[], f: { query: string; category: ServiceCategory | 'all'; status: StatusFilter }): CatalogItem[] {
  return items
    .filter((i) => (f.category === 'all' || i.category === f.category)
      && (f.status === 'all' || (f.status === 'active') === i.active)
      && matchesQuery(f.query, i.label, i.code))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' }));
}

/** Grille de tarifs : recherche (prestation), catégorie de patients (ou « toutes »), tranche d'âge ; triée par prestation puis début le plus récent. */
export function filterRules(
  rules: readonly PriceRule[], labelOf: (code: string) => string,
  f: { query: string; categoryId: string; age: 'all' | 'child' | 'adult' },
): PriceRule[] {
  return rules
    .filter((r) => (f.categoryId === 'all' || (f.categoryId === 'none' ? !r.categoryId : r.categoryId === f.categoryId))
      && (f.age === 'all' || r.age === f.age)
      && matchesQuery(f.query, labelOf(r.itemCode), r.itemCode))
    .sort((a, b) => labelOf(a.itemCode).localeCompare(labelOf(b.itemCode), 'fr', { sensitivity: 'base' }) || b.validFrom.localeCompare(a.validFrom));
}

/** Tranche de la page demandée (page 1 = début), page ramenée dans les bornes. */
export function pageSlice<T>(rows: readonly T[], page: number, perPage: number): { rows: T[]; page: number } {
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * perPage, p * perPage), page: p };
}
