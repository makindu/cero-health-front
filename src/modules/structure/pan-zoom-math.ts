/** Calculs purs du zoom/déplacement (même principe qu'une carte) : testables sans navigateur. */
export interface View { x: number; y: number; k: number }
export interface Size { w: number; h: number }

export const MIN_K = 0.1;
export const MAX_K = 3;
/** Un pas de bouton ou de clavier multiplie ou divise l'échelle par ce facteur. */
export const STEP = 1.25;
/** Part minimale du contenu qui doit rester visible : on ne peut pas « perdre » l'organigramme hors de l'écran. */
export const KEEP = 80;

export const clampK = (k: number): number => Math.min(MAX_K, Math.max(MIN_K, k));

/** Zoom autour d'un point de l'écran (px, py, relatifs à la zone) : ce point reste immobile, comme sur une carte. */
export function zoomAt(view: View, px: number, py: number, nextK: number): View {
  const k = clampK(nextK);
  const ratio = k / view.k;
  return { k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

/** Garde au moins `KEEP` pixels du contenu dans la zone, dans les quatre directions. */
export function clampPan(view: View, content: Size, box: Size): View {
  const keepX = Math.min(KEEP, content.w * view.k, box.w);
  const keepY = Math.min(KEEP, content.h * view.k, box.h);
  return {
    k: view.k,
    x: Math.min(box.w - keepX, Math.max(keepX - content.w * view.k, view.x)),
    y: Math.min(box.h - keepY, Math.max(keepY - content.h * view.k, view.y)),
  };
}

/**
 * Cadrage. `readable` (cadrage initial) : on ne descend pas sous `floor` pour garder le texte lisible, quitte à ne pas tout montrer ;
 * sinon (bouton « Ajuster ») on montre tout le contenu. Jamais agrandi au-delà de 1.
 */
export function fitView(content: Size, box: Size, options: { readable?: boolean; floor?: number; margin?: number; /** Bande réservée en haut (barre d'outils posée sur la zone). */ top?: number } = {}): View {
  const margin = options.margin ?? 24;
  const top = options.top ?? 0;
  if (content.w <= 0 || content.h <= 0 || box.w <= 0 || box.h <= 0) return { x: 0, y: 0, k: 1 };
  const fit = Math.min((box.w - margin * 2) / content.w, (box.h - top - margin * 2) / content.h, 1);
  const k = clampK(options.readable ? Math.max(fit, options.floor ?? 0.5) : fit);
  // Contenu plus large que la zone : on part du bord (la racine reste visible) ; sinon on centre.
  const x = content.w * k + margin * 2 <= box.w ? (box.w - content.w * k) / 2 : margin;
  const y = top + (content.h * k + margin * 2 <= box.h - top ? (box.h - top - content.h * k) / 2 : margin);
  return { x, y, k };
}

/** Curseur de zoom : échelle logarithmique de 0 à 100 (les derniers crans ne sautent pas). */
export const kToSlider = (k: number): number => Math.round((Math.log(clampK(k) / MIN_K) / Math.log(MAX_K / MIN_K)) * 100);
export const sliderToK = (v: number): number => clampK(MIN_K * Math.pow(MAX_K / MIN_K, Math.min(100, Math.max(0, v)) / 100));

/** Facteur de zoom d'un cran de molette ou d'un pincement de pavé tactile (borné pour éviter les sauts). */
export const wheelFactor = (deltaY: number): number => Math.exp(Math.min(60, Math.max(-60, -deltaY)) * 0.004);
