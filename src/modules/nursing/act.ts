import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { referenceFromApi } from '../_shared/reference-data';
import { finance, patientsRef } from '../finance/finance';
import { actApi } from './act-api';
import { createActService } from './act-service';

/** Service des actes prescrits en mode local : la prescription et sa facture sont écrites dans la même transaction. */
const local = createActService(
  {
    run: (fn) => runUnit(fn),
    require: assertPermission,
    patient: (unit, id) => unit.get(patientsRef, id),
    newId: (prefix) => `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`,
    day: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  },
  finance,
);

/** Même interface en local et sur l'API réelle (où les actes d'UN patient sont demandés au serveur). */
export const act = {
  inUnit: local.inUnit,
  list: (patientId?: string) => (referenceFromApi() ? actApi.list(patientId ?? '') : local.list()),
  catalog: () => (referenceFromApi() ? actApi.catalog() : local.catalog()),
  order: (input: Parameters<typeof local.order>[0]) => (referenceFromApi() ? actApi.order(input) : local.order(input)),
  cancel: (input: Parameters<typeof local.cancel>[0]) => (referenceFromApi() ? actApi.cancel(input) : local.cancel(input)),
};
