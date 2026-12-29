import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { linkId, validateGroups, type LinkChange, type OrgGroup, type OrgLink } from './org-links';
import { apiOrgLinks, planSave } from './org-links-api';
import { orgGroupsRef, orgLinksRef } from './org-links-ref';
import { orgSource, orgUnitsRef } from './org-service';

const refuse = (code: string): never => { throw new BusinessRuleError(`structure.${code}`, {}, 'validation'); };

export const orgLinks = {
  list: async (): Promise<OrgLink[]> => (referenceFromApi() ? (await apiOrgLinks.get()).links : runUnit((u) => u.list(orgLinksRef))),
  groups: async (): Promise<OrgGroup[]> => (referenceFromApi() ? (await apiOrgLinks.get()).groups : runUnit((u) => u.list(orgGroupsRef))),

  /** Applique d'un bloc une liste de changements (tout ou rien). `unitId: null` retire le rattachement. */
  async save(changes: readonly LinkChange[], groups?: readonly OrgGroup[]): Promise<number> {
    if (referenceFromApi()) {
      // Connecté : droits et cohérence des groupes revérifiés par le serveur ; les unités sont contrôlées avec la structure lue dans CERO ID CORE.
      const [saved, snapshot] = await Promise.all([apiOrgLinks.get(), orgSource.snapshot()]);
      const plan = planSave(saved, snapshot.units, changes, groups);
      if (plan.problem) return refuse(plan.problem);
      if (plan.changes.length + plan.groups.length > 0) await apiOrgLinks.save(plan.changes, plan.groups);
      return plan.changes.length + plan.groups.length;
    }
    assertPermission(PERMISSIONS.administration.manageServices);
    return runUnit(async (u) => {
      const units = new Map((await u.list(orgUnitsRef)).map((x) => [x.id, x]));
      let applied = 0;
      const known = new Map((await u.list(orgGroupsRef)).map((g) => [g.id, g]));
      if (groups) {
        const merged = new Map(known);
        for (const g of groups) merged.set(g.id, { id: g.id, name: g.name.trim(), itemCodes: [...new Set(g.itemCodes)], active: g.active });
        const problem = validateGroups([...merged.values()]);
        if (problem) return refuse(problem);
        for (const g of groups) {
          const next = merged.get(g.id)!;
          const before = known.get(g.id);
          if (before && before.name === next.name && before.active === next.active && before.itemCodes.join('|') === next.itemCodes.join('|')) continue;
          await u.put(orgGroupsRef, next, { action: 'structure:group' });
          known.set(g.id, next);
          applied += 1;
        }
      }
      for (const c of changes) {
        const key = c.key.trim();
        if ((c.kind !== 'family' && c.kind !== 'item' && c.kind !== 'group') || key === '' || key.length > 80) return refuse('linkInvalid');
        if (c.kind === 'group' && c.unitId !== null && !known.get(key)?.active) return refuse('linkInvalid');
        if (c.unitId !== null) {
          const target = units.get(c.unitId);
          if (!target) return refuse('linkUnitUnknown');
          if (!target.active) return refuse('linkUnitInactive');
        }
        await u.put(orgLinksRef, { id: linkId(c.kind, key), kind: c.kind, key, unitId: c.unitId }, { action: 'structure:link' });
        applied += 1;
      }
      return applied;
    });
  },
};
