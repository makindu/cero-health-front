import { EXPENSES } from '@/core/local/fake-health/expenses';
import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { consumptionsRef } from '../stores/store-service';
import { supplyRequestsRef } from '../supply/supply-service';
import { maintenanceRef } from '../maintenance/maintenance-service';
import { maintenanceSummary, monthSummary, type MaintenanceSummary, type MonthSummary } from './summary-rules';

/** Synthèse du mois (mode local) : relit les dépenses, les demandes d'approvisionnement et la consommation interne. Lecture seule. */
export const summaries = {
  async month(range: { from: string; to: string }): Promise<MonthSummary> {
    assertPermission(PERMISSIONS.reports.activity);
    const [expenses, supplies, consumptions] = await runUnit(async (u) => Promise.all([u.list(EXPENSES), u.list(supplyRequestsRef), u.list(consumptionsRef)]));
    return monthSummary({
      ...range, supplies, consumptions,
      expenses: expenses.map((e) => ({ category: e.account_name, currency: e.currency, amountMinor: e.amount_minor, state: e.state, doneOn: e.done_on })),
    });
  },

  /** Maintenance du mois (mode local) : lecture seule des interventions enregistrées. */
  async maintenance(range: { from: string; to: string }): Promise<MaintenanceSummary> {
    assertPermission(PERMISSIONS.reports.activity);
    return maintenanceSummary(await runUnit((u) => u.list(maintenanceRef)), range.from, range.to);
  },
};
