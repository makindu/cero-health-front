import { healthClient } from '@/core/api';
import { linkId, validateGroups, type GroupProblem, type LinkChange, type LinkKind, type OrgGroup, type OrgLink } from './org-links';
import type { OrgUnit } from './org-rules';

/**
 * Rattachements familles / groupes / prestations → unités de la structure, côté API HEALTH (connecté).
 * Les identifiants d'unité sont des nombres côté serveur (identifiants de CERO ID CORE) et du texte dans l'interface ; la clé d'une
 * « prestation » est l'identifiant de l'article du catalogue. Le serveur garantit l'isolation, des groupes cohérents et le tout-ou-rien ;
 * l'existence et l'état des unités sont contrôlés ici avec la structure lue dans CORE.
 */
interface RawLink { kind: string; key: string; org_unit_id: number | string }
interface RawGroup { code: string; name: string; active: boolean; item_keys: string[] }
interface RawState { links?: RawLink[]; groups?: RawGroup[] }

const KINDS: readonly string[] = ['family', 'group', 'item'];

export const linksFrom = (raw: readonly RawLink[]): OrgLink[] =>
  raw.filter((l) => KINDS.includes(l.kind)).map((l) => ({ id: linkId(l.kind as LinkKind, l.key), kind: l.kind as LinkKind, key: l.key, unitId: String(l.org_unit_id) }));

export const groupsFrom = (raw: readonly RawGroup[]): OrgGroup[] =>
  raw.map((g) => ({ id: g.code, name: g.name, itemCodes: [...g.item_keys], active: g.active }));

/** Corps de la requête : `org_unit_id` nul retire le rattachement. */
export const saveBody = (changes: readonly LinkChange[], groups: readonly OrgGroup[]) => ({
  changes: changes.map((c) => ({ kind: c.kind, key: c.key, org_unit_id: c.unitId === null ? null : Number(c.unitId) })),
  ...(groups.length > 0 ? { groups: groups.map((g) => ({ code: g.id, name: g.name, active: g.active, item_keys: g.itemCodes })) } : {}),
});

export type PlanProblem = GroupProblem | 'linkInvalid' | 'linkUnitUnknown' | 'linkUnitInactive';
export interface SavePlan { problem: PlanProblem | null; changes: LinkChange[]; groups: OrgGroup[] }

/** Contrôles et différences avant l'envoi (pur) : ne renvoie que ce qui change réellement. */
export function planSave(saved: { links: readonly OrgLink[]; groups: readonly OrgGroup[] }, units: readonly OrgUnit[], changes: readonly LinkChange[], groups?: readonly OrgGroup[]): SavePlan {
  const fail = (problem: PlanProblem): SavePlan => ({ problem, changes: [], groups: [] });
  const known = new Map(saved.groups.map((g) => [g.id, g]));
  const merged = new Map(known);
  const changedGroups: OrgGroup[] = [];
  for (const g of groups ?? []) {
    const next: OrgGroup = { id: g.id, name: g.name.trim(), itemCodes: [...new Set(g.itemCodes)], active: g.active };
    merged.set(g.id, next);
    const before = known.get(g.id);
    if (!before || before.name !== next.name || before.active !== next.active || before.itemCodes.join('|') !== next.itemCodes.join('|')) changedGroups.push(next);
  }
  const problem = validateGroups([...merged.values()]);
  if (problem) return fail(problem);

  const byId = new Map(units.map((u) => [u.id, u]));
  const before = new Map(saved.links.map((l) => [l.id, l.unitId]));
  const effective: LinkChange[] = [];
  for (const c of changes) {
    const key = c.key.trim();
    if (!KINDS.includes(c.kind) || key === '' || key.length > 80) return fail('linkInvalid');
    if (c.kind === 'group' && c.unitId !== null && !merged.get(key)?.active) return fail('linkInvalid');
    if (c.unitId !== null) {
      const target = byId.get(c.unitId);
      if (!target || !Number.isInteger(Number(c.unitId))) return fail('linkUnitUnknown');
      if (!target.active) return fail('linkUnitInactive');
    }
    if ((before.get(linkId(c.kind, key)) ?? null) !== c.unitId) effective.push({ kind: c.kind, key, unitId: c.unitId });
  }
  return { problem: null, changes: effective, groups: changedGroups };
}

export const apiOrgLinks = {
  async get(): Promise<{ links: OrgLink[]; groups: OrgGroup[] }> {
    const res = await healthClient.get<RawState>('/org-links');
    const d = (res.data ?? {}) as RawState;
    return { links: linksFrom(d.links ?? []), groups: groupsFrom(d.groups ?? []) };
  },
  /** Tout ou rien côté serveur. */
  async save(changes: readonly LinkChange[], groups: readonly OrgGroup[]): Promise<void> {
    await healthClient.put('/org-links', saveBody(changes, groups));
  },
};
