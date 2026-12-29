import { assertPermission } from '@/core/local/session';
import { defineCollection, runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { staffRepo } from '../administration/data';
import {
  MAX_DEPTH, MAX_LEVEL_LABEL, depthOf, projectImport, validateUnit,
  type HeadCandidate, type ImportRow, type OrgUnit, type UnitDraft,
} from './org-rules';
import { ORG_TEMPLATES, flattenTemplate } from './org-templates';
import { referenceFromApi } from '../_shared/reference-data';
import { apiOrgSource } from './org-api-source';

export const ORG_UNITS_COLLECTION = 'health-org-units-local';
export const ORG_LEVELS_COLLECTION = 'health-org-levels-local';
export const orgUnitsRef = defineCollection<OrgUnit>(ORG_UNITS_COLLECTION);
const LEVELS_ID = 'levels';
interface LevelsDoc { id: string; labels: string[] }
export const orgLevelsRef = defineCollection<LevelsDoc>(ORG_LEVELS_COLLECTION);

export interface OrgSnapshot { levels: string[]; units: OrgUnit[] }

/**
 * Source de la structure. Aujourd'hui : stockage local de l'appareil (démo hors ligne). Plus tard, une seconde source lira
 * l'API de CERO ID CORE avec EXACTEMENT les mêmes méthodes : l'écran et les rapports ne changeront pas.
 */
export interface OrgSource {
  snapshot(): Promise<OrgSnapshot>;
  /** Personnel actif pouvant être désigné responsable (liste fermée). */
  headCandidates(): Promise<HeadCandidate[]>;
  saveLevels(labels: readonly string[]): Promise<string[]>;
  createUnit(draft: UnitDraft): Promise<OrgUnit>;
  updateUnit(id: string, draft: UnitDraft): Promise<OrgUnit>;
  setActive(id: string, active: boolean): Promise<OrgUnit>;
  applyTemplate(templateId: string, lang: string): Promise<number>;
  importUnits(rows: readonly ImportRow[]): Promise<{ created: number; updated: number }>;
}

const refuse = (code: string, params: Record<string, string | number> = {}, kind: 'validation' | 'conflict' = 'validation'): never => {
  throw new BusinessRuleError(`structure.${code}`, params, kind);
};
const newId = (): string => `org-${globalThis.crypto.randomUUID().slice(0, 12)}`;
const guard = (): void => assertPermission(PERMISSIONS.administration.manageStructure);
const clean = (d: UnitDraft): UnitDraft => ({ ...d, code: d.code.trim(), name: d.name.trim() });
const withHead = (u: OrgUnit, head: HeadCandidate | undefined): OrgUnit => {
  const { head: _name, headId: _id, ...rest } = u;
  void _name; void _id;
  return head ? { ...rest, head: head.name, headId: head.id } : rest;
};

/** Personnel actif : seul vivier possible pour un responsable. Lu AVANT d'ouvrir l'unité de travail (pas de lecture externe dans la transaction). */
async function activeStaff(): Promise<HeadCandidate[]> {
  return (await staffRepo.list()).filter((m) => m.status === 'active').map((m) => ({ id: m.id, name: m.name, role: m.role }));
}
/** Vide = pas de responsable. Sinon la personne doit exister dans le personnel actif : aucune création, aucune saisie libre. */
async function resolveHead(headId: string | undefined): Promise<HeadCandidate | undefined> {
  const id = (headId ?? '').trim();
  if (id === '') return undefined;
  const found = (await activeStaff()).find((m) => m.id === id);
  return found ?? refuse('headUnknown');
}

const sorted = (units: OrgUnit[]): OrgUnit[] => units.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'fr'));

export const localOrgSource: OrgSource = {
  snapshot: async () => {
    const stored = await runUnit(async (u) => ({
      levels: (await u.get(orgLevelsRef, LEVELS_ID))?.labels ?? [],
      units: sorted(await u.list(orgUnitsRef)),
    }));
    // Le nom affiché suit la fiche du personnel (changement de nom) ; le rattachement, lui, reste l'identifiant.
    const names = new Map((await staffRepo.list()).map((m) => [m.id, m.name]));
    return { ...stored, units: stored.units.map((x) => (x.headId && names.has(x.headId) ? { ...x, head: names.get(x.headId) } : x)) };
  },

  headCandidates: activeStaff,

  saveLevels: async (labels) => {
    guard();
    const cleaned = labels.map((l) => l.trim()).filter((l) => l !== '');
    if (cleaned.length < 1 || cleaned.length > MAX_DEPTH) return refuse('levelsCount', { max: MAX_DEPTH });
    if (cleaned.some((l) => l.length > MAX_LEVEL_LABEL)) return refuse('levelLength', { max: MAX_LEVEL_LABEL });
    return runUnit(async (u) => {
      const units = await u.list(orgUnitsRef);
      const deepest = units.reduce((m, x) => Math.max(m, depthOf(units, x.id) + 1), 0);
      if (deepest > cleaned.length) return refuse('levelsTooFew', { count: deepest });
      await u.put(orgLevelsRef, { id: LEVELS_ID, labels: cleaned }, { action: 'structure:levels' });
      return cleaned;
    });
  },

  createUnit: async (input) => {
    guard();
    const draft = clean(input);
    const head = await resolveHead(draft.headId);
    return runUnit(async (u) => {
      const units = await u.list(orgUnitsRef);
      const problem = validateUnit(units, draft);
      if (problem) return refuse(problem, { max: MAX_DEPTH });
      const order = units.filter((x) => x.parentId === draft.parentId).reduce((m, x) => Math.max(m, x.order), 0) + 1;
      const row: OrgUnit = withHead({ id: newId(), code: draft.code, name: draft.name, parentId: draft.parentId, active: true, order }, head);
      await u.insert(orgUnitsRef, row, { action: 'structure:create' });
      return row;
    });
  },

  updateUnit: async (id, input) => {
    guard();
    const draft = clean({ ...input, id });
    const head = await resolveHead(draft.headId);
    return runUnit(async (u) => {
      const units = await u.list(orgUnitsRef);
      const current = units.find((x) => x.id === id);
      if (!current) return refuse('unitNotFound', {}, 'conflict');
      const problem = validateUnit(units, draft);
      if (problem) return refuse(problem, { max: MAX_DEPTH });
      const moved = current.parentId !== draft.parentId;
      const order = moved ? units.filter((x) => x.parentId === draft.parentId).reduce((m, x) => Math.max(m, x.order), 0) + 1 : current.order;
      return u.update(orgUnitsRef, id, (r) => withHead({ ...r, code: draft.code, name: draft.name, parentId: draft.parentId, order }, head), { action: moved ? 'structure:move' : 'structure:update' });
    });
  },

  setActive: async (id, active) => {
    guard();
    return runUnit(async (u) => {
      const units = await u.list(orgUnitsRef);
      const current = units.find((x) => x.id === id);
      if (!current) return refuse('unitNotFound', {}, 'conflict');
      if (active) {
        const parent = current.parentId ? units.find((x) => x.id === current.parentId) : undefined;
        if (parent && !parent.active) return refuse('parentInactive');
      } else if (units.some((x) => x.parentId === id && x.active)) {
        return refuse('hasActiveChildren');
      }
      return u.update(orgUnitsRef, id, (r) => ({ ...r, active }), { action: active ? 'structure:activate' : 'structure:deactivate' });
    });
  },

  applyTemplate: async (templateId, lang) => {
    guard();
    const template = ORG_TEMPLATES.find((t) => t.id === templateId);
    if (!template) return refuse('templateUnknown');
    const flat = flattenTemplate(template, lang);
    return runUnit(async (u) => {
      if ((await u.list(orgUnitsRef)).length > 0) return refuse('notEmpty', {}, 'conflict');
      const ids = new Map<string, string>();
      let order = 0;
      for (const f of flat) {
        const id = newId();
        ids.set(f.code, id);
        order += 1;
        await u.insert(orgUnitsRef, { id, code: f.code, name: f.name, parentId: f.parentCode ? ids.get(f.parentCode) ?? null : null, active: true, order }, { action: 'structure:template' });
      }
      await u.put(orgLevelsRef, { id: LEVELS_ID, labels: [...template.levels[lang === 'en' ? 'en' : 'fr']] }, { action: 'structure:levels' });
      return flat.length;
    });
  },

  importUnits: async (rows) => {
    guard();
    const staff = await activeStaff();
    return runUnit(async (u) => {
      const existing = await u.list(orgUnitsRef);
      const levels = (await u.get(orgLevelsRef, LEVELS_ID))?.labels ?? [];
      const projection = projectImport(existing, rows, newId, staff);
      if (projection.errors.length > 0) return refuse('importInvalid', { count: projection.errors.length });
      const before = new Map(existing.map((x) => [x.id, x]));
      let created = 0;
      let updated = 0;
      for (const unit of projection.units) {
        const old = before.get(unit.id);
        if (!old) { await u.insert(orgUnitsRef, unit, { action: 'structure:import' }); created += 1; continue; }
        if (old.name !== unit.name || (old.headId ?? '') !== (unit.headId ?? '') || old.parentId !== unit.parentId) { await u.put(orgUnitsRef, unit, { action: 'structure:import' }); updated += 1; }
      }
      const deepest = projection.units.reduce((m, x) => Math.max(m, depthOf(projection.units, x.id) + 1), 0);
      if (levels.length > 0 && deepest > levels.length) return refuse('levelsTooFew', { count: deepest });
      return { created, updated };
    });
  },
};

/** Source utilisée par l'application : l'API de CERO ID CORE quand HEALTH est connecté, sinon le stockage local (démo hors ligne). Choisie à chaque appel. */
const current = (): OrgSource => (referenceFromApi() ? apiOrgSource : localOrgSource);
export const orgSource: OrgSource = {
  snapshot: () => current().snapshot(),
  headCandidates: () => current().headCandidates(),
  saveLevels: (labels) => current().saveLevels(labels),
  createUnit: (draft) => current().createUnit(draft),
  updateUnit: (id, draft) => current().updateUnit(id, draft),
  setActive: (id, active) => current().setActive(id, active),
  applyTemplate: (templateId, lang) => current().applyTemplate(templateId, lang),
  importUnits: (rows) => current().importUnits(rows),
};
