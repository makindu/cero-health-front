import { assertPermission } from '@/core/local/session';
import { defineCollection, runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { validateCareLinks, type CareLink, type CareLinkChange, type CareUnitLite } from './care-links';
import { orgUnitsRef } from './org-service';

/** Liens services de soins → unités de la structure (propres à HEALTH, mode local). */
export const careLinksRef = defineCollection<CareLink>('health-care-links-local');

export const careLinks = {
  list: (): Promise<CareLink[]> => runUnit((u) => u.list(careLinksRef)),

  /** Applique d'un bloc (tout ou rien). `unitId: null` retire le lien ; rien d'autre n'est modifié. */
  async save(changes: readonly CareLinkChange[], careUnits: readonly CareUnitLite[]): Promise<number> {
    assertPermission(PERMISSIONS.administration.manageServices);
    return runUnit(async (u) => {
      const [links, units] = await Promise.all([u.list(careLinksRef), u.list(orgUnitsRef)]);
      const problem = validateCareLinks(changes, careUnits, units, links);
      if (problem) throw new BusinessRuleError(`structure.careLink.${problem}`, {}, 'validation');
      let applied = 0;
      for (const c of changes) {
        if ((links.find((l) => l.id === c.careUnitId)?.unitId ?? null) === c.unitId) continue;
        await u.put(careLinksRef, { id: c.careUnitId, unitId: c.unitId }, { action: 'structure:care-link' });
        applied += 1;
      }
      return applied;
    });
  },
};
