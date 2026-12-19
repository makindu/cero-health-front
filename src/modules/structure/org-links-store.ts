import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { linkId, validateGroups, type LinkChange, type OrgGroup, type OrgLink } from './org-links';
import { orgGroupsRef, orgLinksRef } from './org-links-ref';
import { orgUnitsRef } from './org-service';

const refuse = (code: string): never => { throw new BusinessRuleError(`structure.${code}`, {}, 'validation'); };

export const orgLinks = {
  list: (): Promise<OrgLink[]> => runUnit((u) => u.list(orgLinksRef)),
  groups: (): Promise<OrgGroup[]> => runUnit((u) => u.list(orgGroupsRef)),

  /** Applique d'un bloc une liste de changements (tout ou rien). `unitId: null` retire le rattachement. */
  async save(changes: readonly LinkChange[], groups?: readonly OrgGroup[]): Promise<number> {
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
