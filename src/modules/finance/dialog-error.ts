import { useSyncExternalStore } from 'react';

/**
 * Refus affiché DANS la fenêtre de saisie : il reste visible jusqu'à ce qu'on le ferme (une alerte ne disparaît pas toute seule comme une notification).
 * Les fenêtres ouvertes (ActionDialog) s'inscrivent ; un refus n'est publié ici que si une fenêtre est ouverte, sinon l'appelant garde sa notification.
 */
let message: string | null = null;
let open = 0;
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());

/** Publie le refus dans la fenêtre ouverte ; false si aucune fenêtre n'est ouverte (l'appelant affiche alors sa notification). */
export function showDialogError(text: string): boolean {
  if (open === 0) return false;
  message = text;
  emit();
  return true;
}
export function clearDialogError(): void { if (message !== null) { message = null; emit(); } }
/** Une fenêtre s'ouvre ou se ferme : le compteur sert à savoir où afficher ; le refus précédent est effacé. */
export function trackDialog(delta: 1 | -1): void { open = Math.max(0, open + delta); message = null; emit(); }

const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useDialogError = (): string | null => useSyncExternalStore(subscribe, () => message, () => null);
