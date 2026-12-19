import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { catalogRef, invoicesRef, ledgerRef } from '../finance/collections';
import { orgGroupsRef, orgLinksRef } from './org-links-ref';
import { orgUnitsRef } from './org-service';
import { revenueByUnit, type RevenueResult } from './org-revenue';
import { civilDay } from './periods';

export interface CatalogEntry { code: string; label: string; category: string; active: boolean }

export const revenueService = {
  /** Recettes de la période par unité (cumul vers le haut). Lecture seule ; droit « rapports ». */
  async byUnit(range: { from: string; to: string }): Promise<RevenueResult> {
    assertPermission(PERMISSIONS.reports.view);
    return runUnit(async (u) => {
      const [units, links, groups, invoices, ledger] = await Promise.all([u.list(orgUnitsRef), u.list(orgLinksRef), u.list(orgGroupsRef), u.list(invoicesRef), u.list(ledgerRef)]);
      return revenueByUnit({ units, links, groups, invoices, ledger, ...range, dayOf: (iso) => civilDay(new Date(iso)) });
    });
  },
  /** Prestations du catalogue (pour choisir une exception de rattachement). */
  catalog: (): Promise<CatalogEntry[]> => runUnit(async (u) => (await u.list(catalogRef)).map((i) => ({ code: i.code, label: i.label, category: i.category, active: i.active }))),
};
