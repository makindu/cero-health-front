import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { rxRef } from '../prescriptions/rx-service';
import { referenceFromApi } from '../_shared/reference-data';
import { readSetting } from '../settings/app-settings';
import { act } from './act';
import { careApi } from './care-api';
import { CARE_EXCEED_KEY, careLines, checkAdministration, type Administration, type CareLine } from './care-rules';
import { actOrdersRef, administrationRef } from './care-collections';

export { administrationRef, CARE_COLLECTION } from './care-collections';

const refuse = (code: string, params: Record<string, string | number> = {}, kind: 'validation' | 'conflict' = 'validation'): never => {
  throw new BusinessRuleError(`care.${code}`, params, kind);
};

export interface GiveCareInput {
  /** Identifiant de l'ordonnance (médicament) ou de la prescription d'actes (si `kind` = « act »). */
  rxId: string;
  kind?: 'act';
  itemIndex: number;
  quantity: number;
  note?: string;
  /** Vrai quand l'infirmier a lu et confirmé les alertes (fréquence, durée). Le plafond, lui, n'est jamais contournable. */
  confirmed?: boolean;
}

/** Soins donnés en ambulatoire (mode local). Le contrôle est refait ICI : l'écran n'est qu'une aide. */
export const careService = {
  /** API réelle : les soins d'UN patient (obligatoire). Mode local : tous les soins. */
  list: (patientId?: string): Promise<Administration[]> => (referenceFromApi() ? careApi.list(patientId ?? '') : localList()),

  give: async (input: GiveCareInput): Promise<Administration> => {
    if (referenceFromApi()) {
      // Le plafond et la remise par la pharmacie sont vérifiés par le serveur ; les actes prescrits n'existent pas encore côté serveur.
      if (input.kind === 'act') return refuse('notAvailable');
      return careApi.give(input);
    }
    return giveLocal(input);
  },
};

const localList = (): Promise<Administration[]> => runUnit(async (u) => (await u.list(administrationRef)).sort((a, b) => b.givenAt.localeCompare(a.givenAt)));

const giveLocal = async (input: GiveCareInput): Promise<Administration> => {
    assertPermission(PERMISSIONS.nursing.record);
    // Réglage de l'établissement lu AVANT l'unité de travail (qui n'accepte que ses propres méthodes). Refus strict par défaut.
    const allowExceed = (await readSetting(CARE_EXCEED_KEY, 'false')) === 'true';
    return runUnit(async (u) => {
      const all = await u.list(administrationRef);
      let patientId: string;
      let line: CareLine | undefined;
      let unit: string | undefined;
      let consultationId: string | undefined;
      if (input.kind === 'act') {
        const order = await u.get(actOrdersRef, input.rxId);
        if (!order || order.status !== 'active') return refuse('rxNotFound');
        // Paiement : assurance d'abord (reste dû du patient), sinon règle de la catégorie ; vérifié ici, pas seulement à l'écran.
        if (!(await act.inUnit.view(u, order)).cleared) return refuse('notPaid');
        if (!order.lines[input.itemIndex]) return refuse('lineNotFound');
        patientId = order.patientId;
        consultationId = order.consultationId;
        line = careLines([], all, patientId, u.now, [order]).find((l) => l.itemIndex === input.itemIndex);
      } else {
        const rx = await u.get(rxRef, input.rxId);
        if (!rx) return refuse('rxNotFound');
        if (rx.status !== 'dispensed') return refuse('notDispensed');
        const item = rx.items[input.itemIndex];
        if (!item) return refuse('lineNotFound');
        patientId = rx.patientId;
        consultationId = rx.consultationId;
        unit = item.unit;
        line = careLines([rx], all, patientId, u.now).find((l) => l.itemIndex === input.itemIndex);
      }
      if (!line) return refuse('lineNotFound');
      const check = checkAdministration(line, input.quantity, u.now, { allowExceed });
      if (check.blocked) return refuse(check.blocked.code, check.blocked.params, check.blocked.code === 'exceedsPrescription' ? 'conflict' : 'validation');
      if (check.warnings.length > 0 && !input.confirmed) return refuse('confirmRequired');
      const row: Administration = {
        id: `adm-${globalThis.crypto.randomUUID().slice(0, 12)}`, rxId: input.rxId, itemIndex: input.itemIndex, patientId,
        label: line.label, quantity: input.quantity, ...(unit ? { unit } : {}), givenAt: u.now.toISOString(), givenBy: u.ctx.actor.name,
        ...(input.kind === 'act' ? { kind: 'act' as const } : {}),
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
        ...(consultationId ? { consultationId } : {}),
        ...(check.exceeded ? { exceeded: true as const } : {}),
      };
      await u.insert(administrationRef, row, { action: 'care:give' });
      return row;
    });
};
