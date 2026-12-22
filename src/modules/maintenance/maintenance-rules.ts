/**
 * Maintenance (règles pures) : interventions faites sur les locaux et les équipements d'un service — date, lieu, objet, intervention, technicien.
 * Une intervention annulée reste en historique (motif, auteur) mais n'est jamais comptée dans un rapport.
 */
/** Type d'intervention : propre à l'entreprise, qui peut en ajouter. Les trois types d'origine (`builtin`) sont traduits par l'application. */
export interface MaintenanceType { id: string; name: string; active: boolean; builtin?: boolean }
export const DEFAULT_TYPES: MaintenanceType[] = [
  { id: 'preventive', name: 'Préventive', active: true, builtin: true },
  { id: 'corrective', name: 'Corrective', active: true, builtin: true },
  { id: 'inspection', name: 'Contrôle', active: true, builtin: true },
];
export const BUILTIN_KINDS: readonly string[] = DEFAULT_TYPES.map((x) => x.id);
export const TYPE_NAME_MAX = 60;
const fold = (v: string): string => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

export interface MaintenanceStep { by: string; byId: string; at: string }
export interface MaintenanceRecord {
  id: string; number: string;
  /** Jour de l'intervention (AAAA-MM-JJ). */ day: string;
  unitId: string; unitName: string;
  /** Lieu précis (salle, bâtiment…). */ place: string;
  /** Équipement ou installation concernée. */ equipment: string;
  /** Identifiant du type et son nom au moment de l'enregistrement (lisible même si le type est renommé plus tard). */ kind: string; kindName: string; intervention: string;
  technician: string; /** Technicien extérieur à l'établissement. */ external: boolean;
  created: MaintenanceStep; updated?: MaintenanceStep;
  cancelled?: MaintenanceStep & { reason: string };
}

export type MaintenanceProblem =
  | 'dayRequired' | 'dayFuture' | 'unitRequired' | 'unitUnknown' | 'equipmentRequired' | 'interventionRequired' | 'technicianRequired' | 'kindInvalid'
  | 'reasonRequired' | 'unknown' | 'alreadyCancelled' | 'typeNameRequired' | 'typeNameTooLong' | 'typeNameTaken';

export interface MaintenanceDraft { day: string; unitId: string; place: string; equipment: string; kind: string; intervention: string; technician: string }

export function validateMaintenance(d: MaintenanceDraft, today: string, kinds: readonly string[]): MaintenanceProblem | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day)) return 'dayRequired';
  if (d.day > today) return 'dayFuture';
  if (d.unitId === '') return 'unitRequired';
  if (d.equipment.trim() === '') return 'equipmentRequired';
  if (!kinds.includes(d.kind)) return 'kindInvalid';
  if (d.intervention.trim() === '') return 'interventionRequired';
  if (d.technician.trim() === '') return 'technicianRequired';
  return null;
}

/** Interventions valides (non annulées) d'une période, filtrées par service si demandé. */
export function inPeriod(records: readonly MaintenanceRecord[], from: string, to: string, unitId?: string): MaintenanceRecord[] {
  return records.filter((r) => !r.cancelled && r.day >= from && r.day <= to && (!unitId || r.unitId === unitId));
}

export interface MaintenanceGroup { unitId: string; unitName: string; items: MaintenanceRecord[] }
export interface KindCount { kind: string; name: string; count: number }
export interface MaintenanceReport { groups: MaintenanceGroup[]; total: number; byKind: KindCount[] }

/** Rapport d'une période : un groupe par service (ordre alphabétique), interventions par date ; totaux par type. */
export function maintenanceReport(records: readonly MaintenanceRecord[], from: string, to: string, unitId?: string): MaintenanceReport {
  const items = inPeriod(records, from, to, unitId);
  const kinds = new Map<string, KindCount>();
  const map = new Map<string, MaintenanceGroup>();
  for (const r of items) {
    const k = kinds.get(r.kind) ?? { kind: r.kind, name: r.kindName || r.kind, count: 0 };
    k.count += 1;
    kinds.set(r.kind, k);
    const g = map.get(r.unitId) ?? { unitId: r.unitId, unitName: r.unitName, items: [] };
    g.items.push(r);
    map.set(r.unitId, g);
  }
  const groups = [...map.values()].sort((a, b) => a.unitName.localeCompare(b.unitName));
  for (const g of groups) g.items.sort((a, b) => a.day.localeCompare(b.day) || a.number.localeCompare(b.number));
  return { groups, total: items.length, byKind: [...kinds.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)) };
}

/** Nom d'un nouveau type : obligatoire, de longueur raisonnable, jamais le même qu'un type existant (accents et majuscules ignorés). */
export function validateTypeName(name: string, existing: readonly { name: string }[]): MaintenanceProblem | null {
  const n = name.trim();
  if (n === '') return 'typeNameRequired';
  if (n.length > TYPE_NAME_MAX) return 'typeNameTooLong';
  if (existing.some((x) => fold(x.name) === fold(n))) return 'typeNameTaken';
  return null;
}
