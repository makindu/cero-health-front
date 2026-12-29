import { careLinks } from '../structure/care-links-store';
import { linkedUnitId, type CareLink, type CareLinkChange, type CareUnitLite } from '../structure/care-links';
import { careUnitCode, hospitalServiceService } from './data';

/**
 * Création de services de soins à partir des unités de la structure de l'entreprise (CERO ID CORE).
 * Règles pures (proposition) puis exécution : chaque unité cochée devient un service de soins de même nom, rattaché à elle.
 * Jamais de doublon : un service existant de même code ou de même nom (correspondance unique, non encore rattaché) est seulement rattaché.
 */
export interface StructureUnitRow { id: string; name: string; code: string; active: boolean; path: string[] }
export interface StructureCandidate {
  unitId: string;
  name: string;
  path: string[];
  /** `create` : nouveau service ; `link` : un service existant correspond, il est seulement rattaché. */
  action: 'create' | 'link';
  /** Code du service à créer (unique dans l'établissement) ou du service existant. */
  careCode: string;
  careUnitId?: string;
  careUnitName?: string;
}

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const MAX_CODE = 30;

/** Unités actives de la structure qui n'ont pas encore de service de soins rattaché, dans l'ordre de l'arbre. */
export function proposeFromStructure(units: readonly StructureUnitRow[], careUnits: readonly CareUnitLite[], links: readonly CareLink[]): StructureCandidate[] {
  const taken = new Set(links.filter((l) => l.unitId).map((l) => l.unitId as string));
  const free = careUnits.filter((c) => !linkedUnitId(links, c.id));
  const used = new Set<string>();
  const codes = new Set(careUnits.map((c) => c.code.trim().toLowerCase()).filter(Boolean));
  const out: StructureCandidate[] = [];
  for (const u of units) {
    if (!u.active || taken.has(u.id)) continue;
    const open = free.filter((c) => !used.has(c.id));
    const byCode = u.code.trim() === '' ? [] : open.filter((c) => c.code.trim().toLowerCase() === u.code.trim().toLowerCase());
    const byName = open.filter((c) => fold(c.name) === fold(u.name));
    const match = byCode.length === 1 ? byCode[0] : byName.length === 1 ? byName[0] : undefined;
    if (match) {
      used.add(match.id);
      out.push({ unitId: u.id, name: u.name, path: u.path, action: 'link', careCode: match.code, careUnitId: match.id, careUnitName: match.name });
      continue;
    }
    const base = careUnitCode(u.code) || careUnitCode(u.name) || 'SERVICE';
    let code = base.slice(0, MAX_CODE);
    for (let n = 2; codes.has(code.toLowerCase()); n += 1) {
      const suffix = `-${n}`;
      code = base.slice(0, MAX_CODE - suffix.length) + suffix;
    }
    codes.add(code.toLowerCase());
    out.push({ unitId: u.id, name: u.name, path: u.path, action: 'create', careCode: code });
  }
  return out;
}

/**
 * Crée les services cochés puis les rattache. Si une création échoue, ce qui est déjà créé est quand même rattaché
 * (aucun service orphelin) et l'erreur est relancée : on peut relancer, les unités déjà traitées ne sont plus proposées.
 */
export async function createServicesFromStructure(picked: readonly StructureCandidate[], unitTypes: Readonly<Record<string, string>>, existing: readonly CareUnitLite[]): Promise<{ created: number; linked: number }> {
  const lite: CareUnitLite[] = [...existing];
  const changes: CareLinkChange[] = [];
  let created = 0;
  let failure: unknown = null;
  for (const c of picked) {
    if (c.action === 'link' && c.careUnitId) {
      changes.push({ careUnitId: c.careUnitId, unitId: c.unitId });
      continue;
    }
    try {
      const res = await hospitalServiceService.create({ name: c.name, code: c.careCode, unitType: unitTypes[c.unitId] || 'other', beds: '' });
      if (!res.id) throw new Error('care-unit.created-without-id');
      lite.push({ id: res.id, name: c.name, code: c.careCode });
      changes.push({ careUnitId: res.id, unitId: c.unitId });
      created += 1;
    } catch (e) {
      failure = e;
      break;
    }
  }
  if (changes.length > 0) await careLinks.save(changes, lite);
  if (failure) throw failure;
  return { created, linked: changes.length - created };
}
