import { healthClient } from '@/core/api';
import { ensureReference, staffByUserId } from '../_shared/reference-data';
import type { MaintenanceInput } from './maintenance-service';
import { BUILTIN_KINDS, type MaintenanceRecord, type MaintenanceType } from './maintenance-rules';

/**
 * Maintenance sur l'API HEALTH (lot D). Même forme que le service local (`maintenance-service.ts`) : les écrans ne voient pas la différence.
 * Correspondances : `unitId` ↔ `department_id` (département Uzisha), `kind` ↔ code du type (les trois d'origine) ou son identifiant numérique, `external` ↔ `is_external`.
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);

/** Types connus (identifiant numérique ↔ clé utilisée par l'interface), rafraîchis à chaque lecture de la liste des types. */
let typeKeys = new Map<string, string>();   // id numérique -> clé interface
let typeIds = new Map<string, string>();    // clé interface -> id numérique

export function typeFrom(r: Row): MaintenanceType {
  const code = text(r.code);
  const builtin = r.is_builtin === true && BUILTIN_KINDS.includes(code);
  return { id: builtin ? code : text(r.id), name: text(r.name), active: r.is_active !== false, ...(builtin ? { builtin: true } : {}) };
}

function remember(list: readonly Row[]): void {
  typeKeys = new Map();
  typeIds = new Map();
  for (const r of list) {
    const t = typeFrom(r);
    typeKeys.set(text(r.id), t.id);
    typeIds.set(t.id, text(r.id));
  }
}

export function recordFrom(r: Row): MaintenanceRecord {
  const cancelled = rec(r.cancelled);
  const author = (id: unknown): { by: string; byId: string } => ({ by: staffByUserId(text(id))?.name ?? '', byId: text(id) });
  const typeId = text(r.type_id);
  return {
    id: text(r.id), number: text(r.number), day: text(r.day),
    unitId: text(r.department_id), unitName: text(r.unit_name),
    place: text(r.place), equipment: text(r.equipment),
    kind: typeKeys.get(typeId) ?? typeId, kindName: text(r.type_name), intervention: text(r.intervention),
    technician: text(r.technician), external: r.is_external === true,
    created: { ...author(r.created_by), at: text(r.created_at) },
    ...(r.updated_at && r.updated_at !== r.created_at ? { updated: { ...author(r.created_by), at: text(r.updated_at) } } : {}),
    ...(r.cancelled ? { cancelled: { ...author(cancelled.by), at: text(cancelled.at), reason: text(cancelled.reason) } } : {}),
  };
}

async function loadTypes(): Promise<MaintenanceType[]> {
  const list = rows((await healthClient.get<Row[]>('/maintenance/types')).data);
  remember(list);
  return list.map(typeFrom).filter((t) => t.active);
}

const body = (input: MaintenanceInput): Record<string, unknown> => ({
  day: input.day, department_id: Number(input.unitId), place: input.place.trim() === '' ? null : input.place.trim(), equipment: input.equipment.trim(),
  type_id: Number(typeIds.get(input.kind) ?? input.kind), intervention: input.intervention.trim(), technician: input.technician.trim(), is_external: input.external,
});

export const maintenanceApi = {
  async list(): Promise<MaintenanceRecord[]> {
    await Promise.all([ensureReference(), loadTypes()]);
    const out: MaintenanceRecord[] = [];
    for (let page = 1; page <= 50; page += 1) {
      const res = await healthClient.get<Row[]>('/maintenance', { params: { per_page: 100, page, with_cancelled: 'true' } });
      const got = rows(res.data);
      out.push(...got.map(recordFrom));
      if (got.length < 100 || page >= (res.meta?.lastPage ?? 1)) break;
    }
    return out;
  },

  types: (): Promise<MaintenanceType[]> => loadTypes(),

  async addType(name: string): Promise<MaintenanceType> {
    const created = typeFrom(rec((await healthClient.post<Row>('/maintenance/types', { name: name.trim() })).data));
    await loadTypes();
    return created;
  },

  /** Départements Uzisha utilisables : ceux auxquels un service de soins est rattaché (l'API ne publie pas d'autre liste). */
  async units(): Promise<{ id: string; name: string }[]> {
    const byDepartment = new Map<string, string>();
    const res = await healthClient.get<Row[]>('/care-units', { params: { per_page: 100, is_active: 'true' } });
    for (const r of rows(res.data)) {
      const dep = text(r.department_id);
      if (dep !== '' && !byDepartment.has(dep)) byDepartment.set(dep, text(r.name));
    }
    return [...byDepartment].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  },

  async save(input: MaintenanceInput & { id?: string }): Promise<MaintenanceRecord> {
    if (typeIds.size === 0) await loadTypes();
    const res = input.id
      ? await healthClient.put<Row>(`/maintenance/${input.id}`, body(input))
      : await healthClient.post<Row>('/maintenance', body(input));
    return recordFrom(rec(res.data));
  },

  async cancel(input: { id: string; reason: string }): Promise<MaintenanceRecord> {
    return recordFrom(rec((await healthClient.post<Row>(`/maintenance/${input.id}/cancel`, { reason: input.reason.trim() })).data));
  },
};
