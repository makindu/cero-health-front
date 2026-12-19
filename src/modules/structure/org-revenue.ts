/**
 * Recettes par unité (pur). « Facturé » = montant net des lignes de factures non annulées émises dans la période ; « Encaissé » = mouvements
 * du grand livre de la période (paiements − remboursements ± contrepassations, plus règlements d'organismes), répartis sur les lignes de la
 * facture au prorata de la part concernée. Les centimes sont répartis au plus fort reste : la somme par unité égale toujours le total.
 * L'unité d'une ligne est celle ENREGISTRÉE sur la ligne à la facturation ; à défaut (factures antérieures), le rattachement ACTUEL.
 */
import type { Invoice, InvoiceLine, LedgerEntry } from '@/core/billing/invoice';
import { unitResolver, type OrgGroup, type OrgLink } from './org-links';
import type { OrgUnit } from './org-rules';

export const NONE = '__none__';
export interface Amounts { invoiced: number; collected: number }
export const emptyAmounts = (): Amounts => ({ invoiced: 0, collected: 0 });

export interface CurrencyRevenue {
  currency: string;
  /** Montants propres à chaque unité (sans ses sous-unités). */
  own: Record<string, Amounts>;
  /** Montants cumulés : l'unité et toute sa descendance. */
  total: Record<string, Amounts>;
  none: Amounts;
  grand: Amounts;
  /** Lignes facturées dont l'unité vient de la ligne elle-même (`snapshot`), du rattachement actuel (`live`) ou d'aucun (`none`). */
  basis: { snapshot: number; live: number; none: number };
}
export interface RevenueResult { currencies: CurrencyRevenue[] }

/** Répartit `amount` (entier, signe conservé) selon `weights`, au plus fort reste ; somme exacte. */
export function allocate(amount: number, weights: readonly number[]): number[] {
  const sign = amount < 0 ? -1 : 1;
  const abs = Math.abs(amount);
  const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (weights.length === 0) return [];
  if (total <= 0) return weights.map((_, i) => (i === 0 ? amount : 0));
  const raw = weights.map((w) => (abs * Math.max(0, w)) / total);
  const floors = raw.map(Math.floor);
  let left = abs - floors.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) { if (left <= 0) break; floors[i] = (floors[i] as number) + 1; left -= 1; }
  return floors.map((x) => sign * x);
}

export interface RevenueInput {
  invoices: readonly Invoice[];
  ledger: readonly LedgerEntry[];
  units: readonly OrgUnit[];
  links: readonly OrgLink[];
  groups?: readonly OrgGroup[];
  /** Jours civils inclus, AAAA-MM-JJ. */
  from: string;
  to: string;
  dayOf: (iso: string) => string;
}

const insurerWeight = (line: InvoiceLine, organizationId?: string): number =>
  line.insurerShares.filter((s) => organizationId === undefined || s.organizationId === organizationId).reduce((sum, s) => sum + s.amount, 0);

export function revenueByUnit(input: RevenueInput): RevenueResult {
  const { invoices, ledger, units, links, from, to, dayOf } = input;
  const resolve = unitResolver(links, input.groups ?? []);
  const known = new Set(units.map((u) => u.id));
  const inPeriod = (iso: string): boolean => { const d = dayOf(iso); return d >= from && d <= to; };
  const byCurrency = new Map<string, { own: Map<string, Amounts>; basis: { snapshot: number; live: number; none: number } }>();
  const bucket = (currency: string) => {
    let b = byCurrency.get(currency);
    if (!b) { b = { own: new Map(), basis: { snapshot: 0, live: 0, none: 0 } }; byCurrency.set(currency, b); }
    return b;
  };
  const attribute = (line: InvoiceLine): { key: string; basis: 'snapshot' | 'live' | 'none' } => {
    if (line.unitId && known.has(line.unitId)) return { key: line.unitId, basis: 'snapshot' };
    const live = resolve({ itemCode: line.itemCode, category: line.category });
    return live && known.has(live) ? { key: live, basis: 'live' } : { key: NONE, basis: 'none' };
  };
  const add = (currency: string, key: string, field: keyof Amounts, value: number): void => {
    if (value === 0) return;
    const own = bucket(currency).own;
    const cell = own.get(key) ?? emptyAmounts();
    cell[field] += value;
    own.set(key, cell);
  };

  for (const inv of invoices) {
    if (inv.status === 'cancelled' || !inPeriod(inv.createdAt)) continue;
    for (const line of inv.lines) {
      const a = attribute(line);
      bucket(inv.currency).basis[a.basis] += 1;
      add(inv.currency, a.key, 'invoiced', line.billable);
    }
  }

  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const entryById = new Map(ledger.map((e) => [e.id, e]));
  for (const entry of ledger) {
    const inv = invoiceById.get(entry.invoiceId);
    if (!inv || !inPeriod(entry.at)) continue;
    let signed = 0;
    if (entry.kind === 'payment' || entry.kind === 'insurerSettlement') signed = entry.amount;
    else if (entry.kind === 'refund') signed = -entry.amount;
    else if (entry.kind === 'reversal') signed = entry.reversalOf && entryById.get(entry.reversalOf)?.kind === 'refund' ? entry.amount : -entry.amount;
    if (signed === 0) continue;
    const weights = inv.lines.map((l) => (entry.kind === 'insurerSettlement' ? insurerWeight(l, entry.organizationId) : l.patientShare));
    const fallback = weights.every((w) => w <= 0) ? inv.lines.map((l) => l.billable) : weights;
    const shares = allocate(signed, fallback);
    inv.lines.forEach((line, i) => add(inv.currency, attribute(line).key, 'collected', shares[i] ?? 0));
  }

  const children = new Map<string | null, string[]>();
  for (const u of units) {
    const parent = u.parentId !== null && known.has(u.parentId) ? u.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), u.id]);
  }
  const currencies = [...byCurrency.entries()].map(([currency, { own, basis }]): CurrencyRevenue => {
    const total: Record<string, Amounts> = {};
    const roll = (id: string, guard: Set<string>): Amounts => {
      if (guard.has(id)) return emptyAmounts();
      const acc = { ...(own.get(id) ?? emptyAmounts()) };
      for (const child of children.get(id) ?? []) {
        const c = roll(child, new Set([...guard, id]));
        acc.invoiced += c.invoiced;
        acc.collected += c.collected;
      }
      total[id] = acc;
      return acc;
    };
    const grand = { ...(own.get(NONE) ?? emptyAmounts()) };
    for (const rootId of children.get(null) ?? []) {
      const r = roll(rootId, new Set());
      grand.invoiced += r.invoiced;
      grand.collected += r.collected;
    }
    return { currency, own: Object.fromEntries(own), total, none: own.get(NONE) ?? emptyAmounts(), grand, basis };
  });
  currencies.sort((a, b) => b.grand.invoiced - a.grand.invoiced || a.currency.localeCompare(b.currency));
  return { currencies };
}
