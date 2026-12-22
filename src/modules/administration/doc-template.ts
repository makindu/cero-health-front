/**
 * Modèles d'en-tête et de pied de page des documents : A4 (PDF, factures) et ticket POS (reçus).
 * Chaque zone est une surface libre : l'établissement y dépose et déplace ses éléments (logo, nom, adresse, contacts, numéros légaux,
 * zones de texte, filet, numéro de page) par glisser-déposer, comme dans un document Word. Les valeurs viennent de la fiche de l'établissement.
 * Positions : x et largeur en fraction de la largeur utile (0 à 1), y et hauteurs en millimètres depuis le haut de la zone.
 * Démo hors ligne : enregistré sur l'appareil. Avec le serveur, le même modèle sera lu et écrit par l'API.
 */
import type { DocEl, DocZone } from '../_shared/export/document-model';
import type { FacilityProfile } from './facility-api';

export type ElKind = 'logo' | 'name' | 'address' | 'contacts' | 'legal' | 'text' | 'rule' | 'page';
export type Align = 'left' | 'center' | 'right';
export type Size = 's' | 'm' | 'l' | 'xl';
export type Target = 'a4' | 'pos';
export type Section = 'header' | 'footer';

export interface CanvasEl { id: string; kind: ElKind; text?: string; x: number; y: number; w: number; size: Size; bold: boolean; align: Align }
export interface Zone { heightMm: number; els: CanvasEl[] }
export interface TargetTemplate { header: Zone; footer: Zone }
export interface DocTemplate { a4: TargetTemplate; pos: TargetTemplate & { widthMm: 58 | 72 | 80 } }

export const MAX_ELS = 30;
export const MAX_TEXT = 300;
/** Largeur utile du A4 (marges du PDF déduites) et marges du ticket POS, en millimètres. */
export const A4_CONTENT_MM = 176;
export const POS_MARGIN_MM = 8;
const HEIGHT_LIMITS: Record<Target, Record<Section, [number, number]>> = { a4: { header: [10, 70], footer: [6, 16] }, pos: { header: [10, 90], footer: [6, 60] } };
export const heightLimits = (target: Target, section: Section): [number, number] => HEIGHT_LIMITS[target][section];
export const contentMm = (target: Target, t: DocTemplate): number => (target === 'a4' ? A4_CONTENT_MM : t.pos.widthMm - POS_MARGIN_MM);
/** Taille du texte en points (PDF) et en pixels CSS (aperçu, impression). */
export const SIZE_PT: Record<Size, number> = { s: 8, m: 10, l: 14, xl: 18 };
const PT_PER_MM = 72 / 25.4;
const KEY = 'health-doc-template-v2-local';

const el = (id: string, kind: ElKind, o: Partial<CanvasEl> & { x: number; y: number; w: number }): CanvasEl => ({ id, kind, size: 'm', bold: false, align: 'left', ...o });

export const DEFAULT_TEMPLATE: DocTemplate = {
  a4: {
    header: { heightMm: 32, els: [
      el('logo', 'logo', { x: 0.8, y: 1, w: 0.2 }),
      el('name', 'name', { x: 0, y: 2, w: 0.78, size: 'xl', bold: true }),
      el('address', 'address', { x: 0, y: 12, w: 0.78, size: 's' }),
      el('contacts', 'contacts', { x: 0, y: 17, w: 0.78, size: 's' }),
      el('legal', 'legal', { x: 0, y: 22, w: 0.78, size: 's' }),
      el('rule', 'rule', { x: 0, y: 30, w: 1 }),
    ] },
    footer: { heightMm: 12, els: [el('rule', 'rule', { x: 0, y: 0.5, w: 1 }), el('page', 'page', { x: 0.7, y: 3, w: 0.3, size: 's', bold: true, align: 'right' })] },
  },
  pos: {
    widthMm: 72,
    header: { heightMm: 38, els: [
      el('logo', 'logo', { x: 0.35, y: 1, w: 0.3 }),
      el('name', 'name', { x: 0, y: 13, w: 1, size: 'l', bold: true, align: 'center' }),
      el('address', 'address', { x: 0, y: 20, w: 1, size: 's', align: 'center' }),
      el('contacts', 'contacts', { x: 0, y: 25, w: 1, size: 's', align: 'center' }),
      el('legal', 'legal', { x: 0, y: 30, w: 1, size: 's', align: 'center' }),
    ] },
    footer: { heightMm: 12, els: [] },
  },
};

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const KINDS: readonly ElKind[] = ['logo', 'name', 'address', 'contacts', 'legal', 'text', 'rule', 'page'];
const num = (v: unknown, fallback: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

function cleanZone(raw: unknown, base: Zone, limits: [number, number], footer: boolean): Zone {
  const o = (raw ?? {}) as { heightMm?: unknown; els?: unknown };
  const heightMm = num(o.heightMm, base.heightMm, limits[0], limits[1]);
  if (!Array.isArray(o.els)) return { heightMm, els: clone(base.els) };
  const els = o.els.slice(0, MAX_ELS).flatMap((x: unknown, i): CanvasEl[] => {
    const e = (x ?? {}) as Record<string, unknown>;
    if (!KINDS.includes(e.kind as ElKind) || (e.kind === 'page' && !footer)) return [];
    const w = num(e.w, 0.5, 0.05, 1);
    return [{
      id: typeof e.id === 'string' && e.id ? e.id : `e${i}`, kind: e.kind as ElKind, ...(e.kind === 'text' ? { text: String(e.text ?? '').slice(0, MAX_TEXT) } : {}),
      x: num(e.x, 0, 0, 1 - w), y: num(e.y, 0, 0, heightMm), w,
      size: e.size === 's' || e.size === 'm' || e.size === 'l' || e.size === 'xl' ? e.size : 'm', bold: e.bold === true,
      align: e.align === 'center' || e.align === 'right' ? e.align : 'left',
    }];
  });
  return { heightMm, els };
}
function cleanTarget(raw: unknown, base: TargetTemplate, target: Target): TargetTemplate {
  const o = (raw ?? {}) as { header?: unknown; footer?: unknown };
  return { header: cleanZone(o.header, base.header, HEIGHT_LIMITS[target].header, false), footer: cleanZone(o.footer, base.footer, HEIGHT_LIMITS[target].footer, true) };
}

/** Modèle enregistré, complété par les valeurs par défaut (jamais d'erreur sur un stockage abîmé). */
export function readTemplate(): DocTemplate {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return clone(DEFAULT_TEMPLATE);
    const saved = JSON.parse(raw) as { a4?: unknown; pos?: unknown };
    const w = (saved.pos as { widthMm?: number } | undefined)?.widthMm;
    return { a4: cleanTarget(saved.a4, DEFAULT_TEMPLATE.a4, 'a4'), pos: { ...cleanTarget(saved.pos, DEFAULT_TEMPLATE.pos, 'pos'), widthMm: w === 58 || w === 80 ? w : 72 } };
  } catch {
    return clone(DEFAULT_TEMPLATE);
  }
}
/** Lève une erreur si le stockage est plein : l'appelant l'annonce à l'utilisateur. */
export function saveTemplate(t: DocTemplate): void { localStorage.setItem(KEY, JSON.stringify(t)); }

/** Texte d'un élément d'après la fiche de l'établissement ; vide = rien à imprimer. */
export function elText(e: CanvasEl, p: FacilityProfile, legal: readonly string[]): string {
  switch (e.kind) {
    case 'name': return p.name.trim();
    case 'address': return p.address.trim();
    case 'contacts': return [p.phone, p.mail, p.website].map((x) => x.trim()).filter(Boolean).join(' · ');
    case 'legal': return legal.join(' · ');
    case 'text': return (e.text ?? '').trim();
    default: return '';
  }
}
const isTextKind = (k: ElKind): boolean => k === 'name' || k === 'address' || k === 'contacts' || k === 'legal' || k === 'text';

/** Zone prête pour le PDF (points) : les textes vides et le logo absent sont omis. */
export function pdfZone(z: Zone, widthPt: number, p: FacilityProfile, legal: readonly string[], hasLogo: boolean): DocZone {
  const els: DocEl[] = [];
  for (const e of z.els) {
    const base = { x: e.x * widthPt, y: e.y * PT_PER_MM, w: e.w * widthPt };
    if (e.kind === 'rule') els.push({ kind: 'rule', ...base });
    else if (e.kind === 'logo') { if (hasLogo) els.push({ kind: 'logo', ...base }); }
    else if (e.kind === 'page') els.push({ kind: 'page', ...base, size: SIZE_PT[e.size], bold: e.bold, align: e.align });
    else { const text = elText(e, p, legal); if (text !== '') els.push({ kind: 'text', text, ...base, size: SIZE_PT[e.size], bold: e.bold, align: e.align }); }
  }
  return { height: z.heightMm * PT_PER_MM, els };
}
/** Modèle A4 pour le PDF : largeur utile du PDF en points. */
export function a4Layout(t: DocTemplate, widthPt: number, p: FacilityProfile, legal: readonly string[], hasLogo: boolean): { header: DocZone; footer: DocZone } {
  return { header: pdfZone(t.a4.header, widthPt, p, legal, hasLogo), footer: pdfZone(t.a4.footer, widthPt, p, legal, hasLogo) };
}

const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const px = (s: Size): number => Math.round(SIZE_PT[s] * (96 / 72) * 10) / 10;

/** Zone en HTML (factures A4, tickets POS) : éléments positionnés comme dans l'éditeur. Vide si rien à imprimer. */
export function zoneHtml(target: Target, section: Section, t: DocTemplate, p: FacilityProfile, legal: readonly string[]): string {
  const z = (target === 'a4' ? t.a4 : t.pos)[section];
  const parts: string[] = [];
  for (const e of z.els) {
    const pos = `position:absolute;left:${(e.x * 100).toFixed(2)}%;top:${e.y}mm;width:${(e.w * 100).toFixed(2)}%;`;
    if (e.kind === 'rule') parts.push(`<div style="${pos}border-top:2px solid #000"></div>`);
    else if (e.kind === 'logo') { if (p.logo) parts.push(`<img src="${esc(p.logo)}" alt="" style="${pos}height:auto;object-fit:contain">`); }
    else if (e.kind === 'page') continue;
    else { const text = elText(e, p, legal); if (text !== '' && isTextKind(e.kind)) parts.push(`<div style="${pos}text-align:${e.align};font-size:${px(e.size)}px;line-height:1.25;${e.bold ? 'font-weight:700;' : ''}">${esc(text)}</div>`); }
  }
  return parts.length === 0 ? '' : `<div style="position:relative;width:100%;height:${z.heightMm}mm;margin-bottom:4px">${parts.join('')}</div>`;
}
export const headerHtml = (target: Target, t: DocTemplate, p: FacilityProfile, legal: readonly string[]): string => zoneHtml(target, 'header', t, p, legal);
export const footerHtml = (target: Target, t: DocTemplate, p: FacilityProfile, legal: readonly string[]): string => zoneHtml(target, 'footer', t, p, legal);
