import { assertPermission, getLocalSession } from '@/core/local/session';
import { defineCollection, runUnit, type Unit } from '@/core/local/unit-of-work';
import { hasPermission, PERMISSIONS as P } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { catalogRef } from '../finance/collections';
import { checkSpec, emptySpec, isComposite, usedAsComponent, type LabSpec } from './lab-specs';
import type { LabRangeRow } from './lab-ranges';
import { specsApi } from './lab-specs-api';

/** Fiches techniques des examens (mode local) : une par examen du catalogue, créée au premier enregistrement. */
export type StoredSpec = LabSpec & { id: string };
export const labSpecsRef = defineCollection<StoredSpec>('health-lab-specs-local');

export const readSpecs = (u: Unit): Promise<StoredSpec[]> => u.list(labSpecsRef);

const refuse = (code: string): never => { throw new BusinessRuleError(`lab.${code}`, {}, 'validation'); };

export interface SpecInput { itemId: string; unit: string; low: number | null; high: number | null; refText: string; components: string[]; ranges?: LabRangeRow[] }

export const labSpecs = {
  /** Fiches existantes (examens sans fiche = aucune valeur de référence connue). */
  list: (): Promise<StoredSpec[]> => {
    if (referenceFromApi()) return specsApi.list();   // le serveur fait foi (et vérifie les droits)
    assertPermission(P.laboratory.view);
    return runUnit((u) => readSpecs(u));
  },

  /**
   * Enregistre la fiche d'un examen : unité, valeurs de référence, composition. Réservé aux personnes qui saisissent les résultats
   * ou gèrent le catalogue (le laborantin complète ainsi les fiches sans passer par un gestionnaire).
   */
  save: (input: SpecInput): Promise<StoredSpec> => {
    if (referenceFromApi()) return specsApi.save(input);   // règles de composition et droits vérifiés par le serveur
    const perms = getLocalSession().user.permissions;
    if (!hasPermission(perms, P.laboratory.resultsEnter) && !hasPermission(perms, P.laboratory.catalog)) assertPermission(P.laboratory.catalog);
    return runUnit(async (u) => {
      const catalog = (await u.list(catalogRef)).filter((c) => c.category === 'laboratory');
      if (!catalog.some((c) => c.id === input.itemId)) return refuse('testNotInCatalog');
      const all = await readSpecs(u);
      const spec: LabSpec = { ...emptySpec(input.itemId), unit: input.unit.trim(), low: input.low, high: input.high, refText: input.refText.trim(), components: input.components, updatedAt: u.now.toISOString(), updatedBy: u.ctx.actor.name };
      const problem = checkSpec(spec, { labItemIds: new Set(catalog.filter((c) => c.active).map((c) => c.id)), others: all.filter((s) => s.itemId !== input.itemId) });
      if (problem) return refuse(`spec${problem[0]!.toUpperCase()}${problem.slice(1)}`);
      if (isComposite(spec) && usedAsComponent(input.itemId, all)) return refuse('specIsComponentOfOther');
      const existing = all.find((s) => s.itemId === input.itemId);
      const row: StoredSpec = { ...spec, id: input.itemId };
      return existing ? u.update(labSpecsRef, existing.id, () => row, { action: 'lab-spec:update' }) : u.insert(labSpecsRef, row, { action: 'lab-spec:create' });
    });
  },
};
