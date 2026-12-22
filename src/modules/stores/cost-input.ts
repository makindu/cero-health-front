import { decimalsOf } from '@/core/money/money';
import { parseNumberText } from '@/utils/numbers';

/** Devise des valeurs de stock : celle de l'établissement (USD dans la démo). Les valeurs sont en unités mineures (centimes). */
export const STOCK_CURRENCY = 'USD';

/** Prix saisi à l'écran (« 3,50 ») → unités mineures (350). Champ vide ou illisible : undefined. */
export function costToMinor(text: string): number | undefined {
  if (text.trim() === '') return undefined;
  const n = parseNumberText(text);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10 ** decimalsOf(STOCK_CURRENCY)) : undefined;
}
