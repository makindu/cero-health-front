import { assertPermission } from '@/core/local/session';
import { defineCollection, runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { validateCareLinks, type CareLink, type CareLinkChange, type CareUnitLite } from './care-links';
import { apiCareLinks } from './care-links-api';
import { orgSource, orgUnitsRef } from './org-service';

/** Liens services de soins → unités de la structure : stockage local (démo) ou API HEALTH (connecté, structure lue dans CERO ID CORE). */
export const careLinksRef = defineCollection<CareLink>('health-care-links-local');

const refuse = (problem: string): never => {
  throw new BusinessRuleError(`structure.careLink.${problem}`, {}, 'validation');
};
const current = (links: readonly CareLink[], careUnitId: string): string | null => links.find((l) => l.id === careUnitId)?.unitId ?? null;

export const careLinks = {
  list: (): Promise<CareLink[]> => (referenceFromApi() ? apiCareLinks.list() : runUnit((u) => u.list(careLinksRef))),

  /** Applique d'un bloc (tout ou rien). `unitId: null` retire le lien ; rien d'autre n'est modifié. */
  async save(changes: readonly CareLinkChange[], careUnits: readonly CareUnitLite[]): Promise<number> {
    if (referenceFromApi()) {
      // Connecté : les droits et l'unicité sont revérifiés par le serveur ; ici on contrôle les unités avec la structure de CORE.
      const [links, snapshot] = await Promise.all([apiCareLinks.list(), orgSource.snapshot()]);
      const problem = validateCareLinks(changes, careUnits, snapshot.units, links);
      if (problem) return refuse(problem);
      const effective = changes.filter((c) => current(links, c.careUnitId) !== c.unitId);
      if (effective.length > 0) await apiCareLinks.save(effective);
      return effective.length;
    }
    assertPermission(PERMISSIONS.administration.manageServices);
    return runUnit(async (u) => {
      const [links, units] = await Promise.all([u.list(careLinksRef), u.list(orgUnitsRef)]);
      const problem = validateCareLinks(changes, careUnits, units, links);
      if (problem) return refuse(problem);
      let applied = 0;
      for (const c of changes) {
        if (current(links, c.careUnitId) === c.unitId) continue;
        await u.put(careLinksRef, { id: c.careUnitId, unitId: c.unitId }, { action: 'structure:care-link' });
        applied += 1;
      }
      return applied;
    });
  },
};
