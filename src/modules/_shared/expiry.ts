/** Délai (en jours) à partir duquel un lot est signalé « bientôt périmé ». */
export const EXPIRY_SOON_DAYS = 90;

export type ExpiryState = 'none' | 'expired' | 'today' | 'soon' | 'ok';

const dayNumber = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y!, m! - 1, d!) / 86_400_000);
};

/** Nombre de jours entre `today` et la péremption (négatif si dépassée). Dates au format AAAA-MM-JJ. */
export const daysUntil = (expiresAt: string, today: string): number => dayNumber(expiresAt) - dayNumber(today);

/**
 * État de péremption d'un lot : « expired » dès le lendemain de la date, « today » le jour même (encore utilisable, à utiliser en priorité),
 * « soon » dans les `EXPIRY_SOON_DAYS` jours qui suivent, « ok » au-delà, « none » sans date.
 */
export function expiryState(expiresAt: string | null | undefined, today: string, soonDays: number = EXPIRY_SOON_DAYS): ExpiryState {
  if (!expiresAt) return 'none';
  const days = daysUntil(expiresAt, today);
  if (days < 0) return 'expired';
  if (days === 0) return 'today';
  return days <= soonDays ? 'soon' : 'ok';
}

/**
 * Lots du même article qu'il faudrait normalement sortir AVANT `chosen` (règle FEFO : premier périmé, premier sorti) :
 * lots encore utilisables, en stock, qui périment plus tôt, ou qui ont une date alors que `chosen` n'en a pas.
 * Retirer un lot déjà périmé n'est jamais signalé : c'est justement ce qu'il faut faire.
 */
export function earlierLots<T extends { id: string; itemId: string; quantity: number; expiresAt: string | null }>(lots: readonly T[], chosen: T, today: string): T[] {
  if (chosen.expiresAt !== null && chosen.expiresAt < today) return [];
  return lots
    .filter((l) => l.id !== chosen.id && l.itemId === chosen.itemId && l.quantity > 0 && l.expiresAt !== null && l.expiresAt >= today && (chosen.expiresAt === null || l.expiresAt < chosen.expiresAt))
    .sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!));
}
