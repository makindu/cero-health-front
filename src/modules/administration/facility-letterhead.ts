import i18n from 'i18next';
import { env } from '@/core/config/env';
import { footerHtml, headerHtml, readTemplate } from './doc-template';
import { readLocalProfile, type FacilityProfile } from './facility-api';

/**
 * En-tête des documents imprimés en mode local (démo hors ligne) : logo, nom, coordonnées et numéros légaux
 * saisis dans Administration. En mode connecté, rien ne change : les documents gardent leur en-tête habituel.
 */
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

/**
 * En-tête HTML d'après le modèle de l'établissement (Administration → Modèles de documents), ou null hors mode local ou tant que la fiche est vide.
 * `compact` : modèle du ticket POS ; sinon modèle A4.
 */
export function localLetterheadHtml(compact = false): string | null {
  if (!env.localMode) return null;
  const p = readLocalProfile();
  if (!p.name && !p.logo) return null;
  const html = headerHtml(compact ? 'pos' : 'a4', readTemplate(), p, legalLines(p));
  return html === '' ? null : html;
}

/** Pied de page HTML d'après le même modèle ; chaîne vide si le modèle n'en a pas. */
export function localFooterHtml(compact = false): string {
  if (!env.localMode) return '';
  return footerHtml(compact ? 'pos' : 'a4', readTemplate(), readLocalProfile(), legalLines(readLocalProfile()));
}

/** Largeur du ticket POS choisie par l'établissement, en millimètres. */
export function posWidthMm(): number { return env.localMode ? readTemplate().pos.widthMm : 72; }
