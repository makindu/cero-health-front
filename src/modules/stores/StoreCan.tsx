import type { ReactNode } from 'react';
import type { StoreRight } from './store-rules';
import type { StoreOverview } from './store-service';

/** Vrai si l'utilisateur a au moins un des droits demandés dans le magasin (ou dans un des magasins si `storeId` est omis). */
export function hasStoreRight(overview: readonly StoreOverview[], storeId: string | undefined, rights: StoreRight | readonly StoreRight[]): boolean {
  const wanted = Array.isArray(rights) ? rights : [rights as StoreRight];
  return overview.some((o) => (storeId === undefined || o.store.id === storeId) && o.store.active && wanted.some((r) => o.rights.includes(r)));
}

/**
 * Affiche l'enfant seulement si l'utilisateur a le droit dans CE magasin. Ce n'est qu'un confort d'affichage :
 * le service refuse de toute façon l'opération sans le droit.
 */
export function StoreCan({ overview, storeId, right, children }: { overview: readonly StoreOverview[]; storeId?: string; right: StoreRight | readonly StoreRight[]; children: ReactNode }) {
  return hasStoreRight(overview, storeId, right) ? <>{children}</> : null;
}
