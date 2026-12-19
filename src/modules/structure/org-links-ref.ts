import { defineCollection, type Unit } from '@/core/local/unit-of-work';
import { unitResolver, type LinkTarget, type OrgGroup, type OrgLink } from './org-links';

/**
 * Rattachements PROPRES À HEALTH (famille de prestations ou prestation → unité de l'arbre de l'entreprise).
 * Stockés dans les données de HEALTH, pas dans l'arbre : une autre application rattache ses propres objets sur le même arbre.
 * Fichier volontairement minimal : la facturation l'importe sans tirer le reste de la structure.
 */
export const ORG_LINKS_COLLECTION = 'health-org-links-local';
export const orgLinksRef = defineCollection<OrgLink>(ORG_LINKS_COLLECTION);

export const ORG_GROUPS_COLLECTION = 'health-org-groups-local';
export const orgGroupsRef = defineCollection<OrgGroup>(ORG_GROUPS_COLLECTION);

/** Résolveur « prestation → unité » lu dans l'unité de travail en cours (la facturation enregistre l'unité sur chaque ligne). */
export async function unitResolverIn(u: Unit): Promise<(target: LinkTarget) => string | undefined> {
  return unitResolver(await u.list(orgLinksRef), await u.list(orgGroupsRef));
}
