import { useSyncExternalStore } from 'react';

/**
 * Entrée du menu mise en évidence (recherche dans le menu) : celle qui est proposée, puis celle qu'on vient d'ouvrir (quelques secondes).
 */
let current: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());

/** `id` = null : plus rien de mis en évidence. `ms` = 0 : reste jusqu'au prochain appel ; sinon s'efface après `ms` millisecondes. */
export function highlightNav(id: string | null, ms = 0): void {
  if (timer) clearTimeout(timer);
  timer = undefined;
  if (current !== id) { current = id; emit(); }
  if (id !== null && ms > 0) timer = setTimeout(() => { current = null; timer = undefined; emit(); }, ms);
}

export const getNavHighlight = (): string | null => current;

export function useNavHighlight(): string | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => current, () => null);
}
