/**
 * Lien entre les SERVICES DE SOINS de HEALTH (rendez-vous, consultations, lits) et les UNITÉS DE LA STRUCTURE de l'entreprise (CERO ID CORE).
 * Le lien appartient à HEALTH et pointe vers des IDENTIFIANTS : jamais de renommage ni de suppression d'un service existant, donc l'historique
 * des entreprises déjà en production reste intact. Règles pures : aucune dépendance au stockage ni à l'interface.
 */
export interface CareLink { id: string; unitId: string | null }
export interface CareUnitLite { id: string; name: string; code: string }
export interface OrgUnitLite { id: string; name: string; code: string; active: boolean }
export interface CareLinkChange { careUnitId: string; unitId: string | null }
export interface CareSuggestion { careUnitId: string; unitId: string; reason: 'code' | 'name' }
export type CareLinkProblem = 'careUnitUnknown' | 'unitUnknown' | 'unitInactive' | 'unitTaken';

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const linkedUnitId = (links: readonly CareLink[], careUnitId: string): string | null => links.find((l) => l.id === careUnitId)?.unitId ?? null;

/**
 * Propose un rattachement pour chaque service non rattaché : même code, sinon même nom (sans accent ni casse), à condition que la correspondance
 * soit UNIQUE et que l'unité ne soit pas déjà prise. Une proposition n'est jamais appliquée seule : l'administrateur confirme.
 */
export function suggestLinks(careUnits: readonly CareUnitLite[], orgUnits: readonly OrgUnitLite[], links: readonly CareLink[]): CareSuggestion[] {
  const taken = new Set(links.filter((l) => l.unitId).map((l) => l.unitId as string));
  const free = orgUnits.filter((u) => u.active);
  const out: CareSuggestion[] = [];
  for (const c of careUnits) {
    if (linkedUnitId(links, c.id)) continue;
    const available = free.filter((u) => !taken.has(u.id));
    const byCode = c.code.trim() === '' ? [] : available.filter((u) => u.code.trim().toLowerCase() === c.code.trim().toLowerCase());
    const byName = available.filter((u) => fold(u.name) === fold(c.name));
    const pick = byCode.length === 1 ? { unit: byCode[0]!, reason: 'code' as const } : byName.length === 1 ? { unit: byName[0]!, reason: 'name' as const } : null;
    if (!pick) continue;
    taken.add(pick.unit.id);
    out.push({ careUnitId: c.id, unitId: pick.unit.id, reason: pick.reason });
  }
  return out;
}

/** Contrôle d'un lot de changements appliqué sur l'état actuel : unités connues et actives, une unité de structure pour un seul service. */
export function validateCareLinks(changes: readonly CareLinkChange[], careUnits: readonly CareUnitLite[], orgUnits: readonly OrgUnitLite[], links: readonly CareLink[]): CareLinkProblem | null {
  const next = new Map(links.map((l) => [l.id, l.unitId]));
  for (const c of changes) {
    if (!careUnits.some((x) => x.id === c.careUnitId)) return 'careUnitUnknown';
    if (c.unitId !== null) {
      const target = orgUnits.find((u) => u.id === c.unitId);
      if (!target) return 'unitUnknown';
      if (!target.active) return 'unitInactive';
    }
    next.set(c.careUnitId, c.unitId);
  }
  const used = [...next.values()].filter((v): v is string => v !== null);
  return new Set(used).size === used.length ? null : 'unitTaken';
}

/** « clé du service » (celle des mouvements) → nom de l'unité de structure qui lui est rattachée ; les services non rattachés n'y figurent pas. */
export function serviceNames(services: readonly { id: string; key: string }[], links: readonly CareLink[], orgUnits: readonly OrgUnitLite[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of services) {
    const unit = orgUnits.find((u) => u.id === linkedUnitId(links, s.id));
    if (unit && !out.has(s.key)) out.set(s.key, unit.name);
  }
  return out;
}

/** Remplace la clé de service d'un mouvement par le nom de son unité de structure quand le lien existe ; sinon la clé reste telle quelle. */
export function renameServices<T extends { service: string }>(events: readonly T[], names: ReadonlyMap<string, string>): T[] {
  return events.map((e) => (names.has(e.service) ? { ...e, service: names.get(e.service)! } : e));
}
