import { useCallback, useState } from 'react';
import { env } from '@/core/config/env';
import { getLocalSession } from '@/core/local/session';

/** Identifiant stable de l'utilisateur connecté, pour ranger sa mise en page (mode local : le compte de la session). */
function userKey(): string {
  try { return env.localMode ? getLocalSession().user.id : 'user'; } catch { return 'user'; }
}
const storageKey = (): string => `cero-health.dashboard.hidden.${userKey()}`;

function read(): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey());
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

/**
 * Modules masqués par l'utilisateur sur son tableau de bord (préférence personnelle, gardée sur l'appareil).
 * Masquer un module le décharge aussi : il n'est ni chargé ni interrogé.
 */
export function useHiddenWidgets(): { hidden: ReadonlySet<string>; toggle: (id: string) => void; reset: () => void } {
  const [ids, setIds] = useState<string[]>(read);
  const save = useCallback((next: string[]) => {
    setIds(next);
    try { window.localStorage.setItem(storageKey(), JSON.stringify(next)); } catch { /* stockage indisponible : la préférence vaut pour cette session */ }
  }, []);
  const toggle = useCallback((id: string) => save(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]), [ids, save]);
  const reset = useCallback(() => save([]), [save]);
  return { hidden: new Set(ids), toggle, reset };
}
