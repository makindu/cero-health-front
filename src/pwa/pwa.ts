import { useSyncExternalStore } from 'react';

/**
 * Application installable (PWA) : enregistrement du service worker, invite d'installation et mise à jour proposée.
 * Désactivé dans les applications natives (Tauri, Capacitor) et en développement.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PwaState {
  /** Le navigateur propose l'installation (Chrome, Edge, Android…). */
  canInstall: boolean;
  /** Une nouvelle version est prête : « Actualiser » l'applique. */
  updateReady: boolean;
  /** Déjà installée / ouverte comme application. */
  installed: boolean;
}

const DISMISS_KEY = 'cero-health:pwa-install-dismissed';
const DISMISS_DAYS = 14;

export const isNativeShell = (): boolean => typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || 'Capacitor' in window);

export const isStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)').matches : false;
  return mq || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
};

/** iPhone / iPad (y compris iPadOS qui se présente comme un Mac) : pas d'invite automatique, il faut passer par « Partager ». */
export const isIos = (ua: string, maxTouchPoints: number): boolean => /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && maxTouchPoints > 1);

export const isDismissed = (raw: string | null, now: number): boolean => {
  const at = Number(raw);
  return Number.isFinite(at) && at > 0 && now - at < DISMISS_DAYS * 86_400_000;
};

let deferred: InstallPromptEvent | null = null;
let waiting: ServiceWorker | null = null;
let state: PwaState = { canInstall: false, updateReady: false, installed: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<PwaState>): void => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const readDismissed = (): boolean => {
  try { return isDismissed(globalThis.localStorage?.getItem(DISMISS_KEY) ?? null, Date.now()); } catch { return false; }
};
export const dismissInstall = (): void => {
  try { globalThis.localStorage?.setItem(DISMISS_KEY, String(Date.now())); } catch { /* sans stockage : l'invite reviendra */ }
};

/** À appeler une fois au démarrage (web seulement). */
export function registerPwa(): void {
  if (typeof window === 'undefined' || isNativeShell()) return;
  set({ installed: isStandalone() });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    set({ canInstall: false, installed: true });
  });

  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  const url = `${import.meta.env.BASE_URL}sw.js`;
  void navigator.serviceWorker.register(url).then((reg) => {
    const watch = (w: ServiceWorker | null): void => {
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; set({ updateReady: true }); }
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; set({ updateReady: true }); }
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    // Vérifie une nouvelle version toutes les heures et au retour sur l'application.
    const check = (): void => { void reg.update().catch(() => undefined); };
    window.setInterval(check, 3_600_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(() => undefined);

  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !waiting) return; // premier contrôle d'une première installation : rien à recharger
    reloaded = true;
    window.location.reload();
  });
}

export async function installApp(): Promise<boolean> {
  if (!deferred) return false;
  const ev = deferred;
  deferred = null;
  set({ canInstall: false });
  await ev.prompt();
  return (await ev.userChoice).outcome === 'accepted';
}

export function applyUpdate(): void {
  waiting?.postMessage({ type: 'skip-waiting' });
}

export function usePwa(): PwaState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state, () => state);
}
