import i18n from 'i18next';
import { env } from '@/core/config/env';
import { readLocalProfile, type FacilityProfile } from './facility-api';

/**
 * En-tête des documents imprimés en mode local (démo hors ligne) : logo, nom, coordonnées et numéros légaux
 * saisis dans Administration. En mode connecté, rien ne change : les documents gardent leur en-tête habituel.
 */
const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const label = (key: string): string => i18n.t(`facility.${key}`, { ns: 'administration' });
const clean = (items: (string | undefined | false)[]): string[] => items.filter((x): x is string => Boolean(x && x.trim()));

/** Numéros légaux (RCCM, identification nationale, impôt, autorisation), libellés dans la langue active. */
export function legalLines(p: FacilityProfile): string[] {
  return clean([
    p.rccm && `${label('rccm')} : ${p.rccm}`,
    p.nationalId && `${label('nationalId')} : ${p.nationalId}`,
    p.taxNumber && `${label('taxNumber')} : ${p.taxNumber}`,
    p.authorization && `${label('authorization')} : ${p.authorization}`,
  ]);
}

/** Lignes d'identité complémentaires du reçu (e-mail, puis numéros légaux). */
export function identityLines(p: FacilityProfile): string[] {
  return clean([p.mail, ...legalLines(p)]);
}

/** Bloc d'en-tête HTML, ou null hors mode local ou tant que la fiche est vide. `compact` : version centrée pour un ticket étroit. */
export function localLetterheadHtml(compact = false): string | null {
  if (!env.localMode) return null;
  const p = readLocalProfile();
  if (!p.name && !p.logo) return null;
  const contact = clean([p.address, p.phone, p.mail]).join(' · ');
  const legal = legalLines(p).join(' · ');
  const logo = p.logo ? `<img src="${esc(p.logo)}" alt="" style="max-height:${compact ? 14 : 20}mm;max-width:${compact ? 40 : 36}mm;object-fit:contain">` : '';
  const text = `<div style="${compact ? 'text-align:center' : ''}"><div style="font-size:${compact ? 13 : 17}px;font-weight:700">${esc(p.name)}</div>${contact ? `<div style="font-size:${compact ? 9 : 10.5}px">${esc(contact)}</div>` : ''}${legal ? `<div style="font-size:${compact ? 8.5 : 10}px">${esc(legal)}</div>` : ''}</div>`;
  return compact
    ? `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;margin-bottom:4px">${logo}${text}</div>`
    : `<div style="display:flex;align-items:center;gap:12px;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px">${logo}${text}</div>`;
}
