/**
 * Modèle de présentation de la clôture, PROPRE À CHAQUE ENTREPRISE : quelles parties afficher, dans quel ordre, sous quel titre.
 * Il ne change jamais les chiffres figés : il décide seulement de ce qui est montré. Les mises à jour du produit (nouvelles parties) s'ajoutent
 * à la fin, MASQUÉES : la présentation déjà réglée par l'entreprise ne bouge pas, elle choisit quand les afficher.
 * Démo hors ligne : gardé sur l'appareil ; connecté : réglage de l'établissement côté serveur (voir docs/contrat-api.md).
 */
/** `isNew` : partie apparue avec une mise à jour, pas encore réglée par l'entreprise (non enregistré). */
export interface TemplateSection { id: string; enabled: boolean; title?: string; isNew?: true }
export interface ClosureTemplate { version: 1; sections: TemplateSection[] }

const KEY = 'health-closure-template-local';
export const TITLE_MAX = 80;

/** Modèle effectif : le modèle enregistré, nettoyé et complété par les parties que le produit connaît. */
export function resolveTemplate(stored: unknown, known: readonly string[]): ClosureTemplate {
  const list = typeof stored === 'object' && stored !== null && Array.isArray((stored as { sections?: unknown }).sections) ? (stored as { sections: unknown[] }).sections : null;
  if (!list) return { version: 1, sections: known.map((id) => ({ id, enabled: true })) };
  const seen = new Set<string>();
  const sections: TemplateSection[] = [];
  for (const item of list) {
    const s = item as Partial<TemplateSection> | null;
    if (!s || typeof s.id !== 'string' || !known.includes(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    const title = typeof s.title === 'string' ? s.title.trim().slice(0, TITLE_MAX) : '';
    sections.push({ id: s.id, enabled: s.enabled !== false, ...(title ? { title } : {}) });
  }
  for (const id of known) if (!seen.has(id)) sections.push({ id, enabled: false, isNew: true });
  return { version: 1, sections };
}

export function readClosureTemplate(known: readonly string[]): ClosureTemplate {
  try { const raw = localStorage.getItem(KEY); return resolveTemplate(raw ? JSON.parse(raw) : null, known); } catch { return resolveTemplate(null, known); }
}

export function saveClosureTemplate(t: ClosureTemplate): void {
  localStorage.setItem(KEY, JSON.stringify(t));
}

export function resetClosureTemplate(): void {
  try { localStorage.removeItem(KEY); } catch { /* rien à retirer */ }
}
