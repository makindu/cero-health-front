import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { finance, patientsRef } from '../finance/finance';
import { createActService } from './act-service';

/** Service des actes prescrits (mode local) : la prescription et sa facture sont écrites dans la même transaction. */
export const act = createActService(
  {
    run: (fn) => runUnit(fn),
    require: assertPermission,
    patient: (unit, id) => unit.get(patientsRef, id),
    newId: (prefix) => `${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`,
    day: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  },
  finance,
);
