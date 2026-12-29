import { healthClient } from '@/core/api';
import type { CareLink, CareLinkChange } from './care-links';

/**
 * Liens services de soins → unités de la structure, côté API HEALTH (connecté).
 * Les identifiants sont des nombres côté serveur et du texte dans l'interface (comme pour la structure lue dans CERO ID CORE).
 * Le serveur garantit l'isolation par établissement, des services connus et « une unité pour un seul service » ; l'existence et l'état
 * des unités sont contrôlés ici avec la structure lue dans CERO ID CORE.
 */
interface RawLink { care_unit_id: number | string; org_unit_id: number | string }

export const linkFrom = (r: RawLink): CareLink => ({ id: String(r.care_unit_id), unitId: String(r.org_unit_id) });

/** Corps de la requête : `org_unit_id` nul retire le lien. */
export const changesBody = (changes: readonly CareLinkChange[]): { changes: { care_unit_id: number; org_unit_id: number | null }[] } => ({
  changes: changes.map((c) => ({ care_unit_id: Number(c.careUnitId), org_unit_id: c.unitId === null ? null : Number(c.unitId) })),
});

export const apiCareLinks = {
  list: async (): Promise<CareLink[]> => {
    const res = await healthClient.get<RawLink[]>('/care-unit-links');
    return (Array.isArray(res.data) ? res.data : []).map(linkFrom);
  },
  /** Tout ou rien côté serveur. */
  save: async (changes: readonly CareLinkChange[]): Promise<void> => {
    await healthClient.put('/care-unit-links', changesBody(changes));
  },
};
