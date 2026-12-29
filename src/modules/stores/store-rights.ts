import type { StoreRightCode } from './transfers-api';

/** Niveaux de stock qui donnent déjà tous les droits sur le magasin (chef du dépôt, « tous »). */
export const ALL_RIGHTS_LEVELS: readonly string[] = ['all', 'chief'];

/** Ajoute ou retire un droit sans doublon ; l'ordre du catalogue n'a pas d'importance côté serveur. */
export function mergeRights(current: readonly StoreRightCode[], right: StoreRightCode, on: boolean): StoreRightCode[] {
  const rest = current.filter((r) => r !== right);
  return on ? [...rest, right] : rest;
}
