import { healthClient } from '@/core/api';
import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { referenceFromApi } from '../_shared/reference-data';
import { catalogRef, invoicesRef, ledgerRef } from '../finance/collections';
import { orgGroupsRef, orgLinksRef } from './org-links-ref';
import { orgSource, orgUnitsRef } from './org-service';
import { revenueByUnit, type RevenueResult } from './org-revenue';
import { apiRevenue, revenueFromApi } from './org-revenue-api';
import { civilDay } from './periods';

export interface CatalogEntry { code: string; label: string; category: string; active: boolean }

type Row = Record<string, unknown>;
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/** Famille d'une prestation du catalogue connecté (même règle que le serveur pour les factures directes). */
export const familyOfNature = (nature: string): string => (nature === 'medication' ? 'pharmacy' : nature === 'consumable' || nature === 'medical_device' ? 'consumable' : 'procedure');

/** Prestation du catalogue de l'API : son identifiant sert de clé de rattachement (`code`). */
export function catalogEntryFrom(r: Row): CatalogEntry {
  const a = rec(r.article);
  const name = str(a.name) || str(r.generic_name);
  const strength = str(r.strength);
  return { code: str(r.id), label: strength && !name.includes(strength) ? `${name} ${strength}` : name, category: familyOfNature(str(r.nature)), active: r.is_active !== false && r.is_active !== 0 };
}

async function apiCatalog(): Promise<CatalogEntry[]> {
  const out: CatalogEntry[] = [];
  for (let page = 1; page <= 30; page += 1) {
    const res = await healthClient.get<Row[]>('/catalog-items', { params: { per_page: 100, page } });
    for (const r of Array.isArray(res.data) ? res.data : []) out.push(catalogEntryFrom(rec(r)));
    if (page >= (res.meta?.lastPage ?? 1)) break;
  }
  return out.filter((c) => c.code !== '' && c.label !== '').sort((a, b) => a.label.localeCompare(b.label));
}

export const revenueService = {
  /** Recettes de la période par unité (cumul vers le haut). Lecture seule ; droit « rapports ». */
  async byUnit(range: { from: string; to: string }): Promise<RevenueResult> {
    if (referenceFromApi()) {
      // Connecté : le serveur calcule (droits et période vérifiés) ; le cumul vers le haut se fait avec la structure lue dans CERO ID CORE.
      const [raw, snapshot] = await Promise.all([apiRevenue.get(range), orgSource.snapshot()]);
      return revenueFromApi(raw, snapshot.units);
    }
    assertPermission(PERMISSIONS.reports.view);
    return runUnit(async (u) => {
      const [units, links, groups, invoices, ledger] = await Promise.all([u.list(orgUnitsRef), u.list(orgLinksRef), u.list(orgGroupsRef), u.list(invoicesRef), u.list(ledgerRef)]);
      return revenueByUnit({ units, links, groups, invoices, ledger, ...range, dayOf: (iso) => civilDay(new Date(iso)) });
    });
  },
  /** Prestations du catalogue (pour choisir une exception de rattachement). */
  catalog: (): Promise<CatalogEntry[]> => (referenceFromApi() ? apiCatalog() : runUnit(async (u) => (await u.list(catalogRef)).map((i) => ({ code: i.code, label: i.label, category: i.category, active: i.active })))),
};
