import { EXPENSES } from '@/core/local/fake-health/expenses';
import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { orgSource } from '../structure/org-service';
import { revenueService } from '../structure/org-revenue-service';
import { serviceResult, type ResultReport } from './result-rules';

/** Résultat par service (mode local) : recettes de la structure moins dépenses validées de la liste des dépenses. Lecture seule. */
export const results = {
  async report(range: { from: string; to: string }): Promise<ResultReport> {
    assertPermission(PERMISSIONS.reports.activity);
    const [snapshot, revenue, expenses] = await Promise.all([orgSource.snapshot(), revenueService.byUnit(range), runUnit((u) => u.list(EXPENSES))]);
    return serviceResult({
      units: snapshot.units, revenue, ...range,
      expenses: expenses.map((e) => ({ unitId: e.care_unit_id === null ? null : String(e.care_unit_id), currency: e.currency, amountMinor: e.amount_minor, state: e.state, doneOn: e.done_on })),
    });
  },
};
