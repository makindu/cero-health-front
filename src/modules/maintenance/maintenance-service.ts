import { assertPermission } from '@/core/local/session';
import { defineCollection, runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { orgSource } from '../structure/org-service';
import { civilDay } from '../structure/periods';
import { nextNumber } from '../stores/store-rules';
import { DEFAULT_TYPES, validateMaintenance, validateTypeName, type MaintenanceDraft, type MaintenanceProblem, type MaintenanceRecord, type MaintenanceType } from './maintenance-rules';

export const maintenanceRef = defineCollection<MaintenanceRecord>('health-maintenance-local');
/** Types d'intervention de l'entreprise (les trois d'origine, plus ceux que les utilisateurs ajoutent). */
export const maintenanceTypesRef = defineCollection<MaintenanceType>('health-maintenance-types-local', DEFAULT_TYPES);

const refuse = (code: MaintenanceProblem): never => { throw new BusinessRuleError(`maintenance.${code}`, {}, 'validation'); };
const newId = (): string => `mt-${globalThis.crypto.randomUUID().slice(0, 10)}`;
export interface MaintenanceInput extends MaintenanceDraft { external: boolean }

/** Interventions de maintenance (mode local). Voir, enregistrer/modifier, annuler : droits `health.maintenance.*`. */
export const maintenance = {
  async list(): Promise<MaintenanceRecord[]> {
    assertPermission(PERMISSIONS.maintenance.view);
    return (await runUnit((u) => u.list(maintenanceRef))).sort((a, b) => b.day.localeCompare(a.day) || b.number.localeCompare(a.number));
  },

  async types(): Promise<MaintenanceType[]> {
    assertPermission(PERMISSIONS.maintenance.view);
    return (await runUnit((u) => u.list(maintenanceTypesRef))).filter((x) => x.active);
  },

  /** Ajoute un type d'intervention à la liste de l'entreprise ; il est aussitôt disponible pour tous. */
  async addType(name: string): Promise<MaintenanceType> {
    assertPermission(PERMISSIONS.maintenance.record);
    return runUnit(async (u) => {
      const problem = validateTypeName(name, await u.list(maintenanceTypesRef));
      if (problem) return refuse(problem);
      return u.insert(maintenanceTypesRef, { id: `type-${globalThis.crypto.randomUUID().slice(0, 10)}`, name: name.trim(), active: true }, { action: 'maintenance:type' });
    });
  },

  async units(): Promise<{ id: string; name: string }[]> {
    assertPermission(PERMISSIONS.maintenance.view);
    return (await orgSource.snapshot()).units.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name })).sort((a, b) => a.name.localeCompare(b.name));
  },

  async save(input: MaintenanceInput & { id?: string }): Promise<MaintenanceRecord> {
    assertPermission(PERMISSIONS.maintenance.record);
    const org = await orgSource.snapshot();
    const unit = org.units.find((x) => x.id === input.unitId && x.active);
    const types = await runUnit((u) => u.list(maintenanceTypesRef));
    const type = types.find((x) => x.active && x.id === input.kind);
    const problem = validateMaintenance(input, civilDay(new Date()), types.filter((x) => x.active).map((x) => x.id));
    if (problem) return refuse(problem);
    if (!unit || !type) return refuse(!unit ? 'unitUnknown' : 'kindInvalid');
    const fields = {
      day: input.day, unitId: unit.id, unitName: unit.name, place: input.place.trim(), equipment: input.equipment.trim(), kind: type.id, kindName: type.name,
      intervention: input.intervention.trim(), technician: input.technician.trim(), external: input.external,
    };
    return runUnit(async (u) => {
      const step = { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString() };
      if (input.id) {
        const current = await u.get(maintenanceRef, input.id);
        if (!current) return refuse('unknown');
        if (current.cancelled) return refuse('alreadyCancelled');
        return u.update(maintenanceRef, input.id, (x) => ({ ...x, ...fields, updated: step }), { action: 'maintenance:update' });
      }
      const all = await u.list(maintenanceRef);
      return u.insert(maintenanceRef, { id: newId(), number: nextNumber('MT', all, u.now.getFullYear()), ...fields, created: step }, { action: 'maintenance:create' });
    });
  },

  async cancel(input: { id: string; reason: string }): Promise<MaintenanceRecord> {
    assertPermission(PERMISSIONS.maintenance.record);
    if (input.reason.trim() === '') return refuse('reasonRequired');
    return runUnit(async (u) => {
      const current = await u.get(maintenanceRef, input.id);
      if (!current) return refuse('unknown');
      if (current.cancelled) return refuse('alreadyCancelled');
      return u.update(maintenanceRef, input.id, (x) => ({ ...x, cancelled: { by: u.ctx.actor.name, byId: u.ctx.actor.id, at: u.now.toISOString(), reason: input.reason.trim() } }), { action: 'maintenance:cancel' });
    });
  },
};
