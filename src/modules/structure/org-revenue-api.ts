import { healthClient } from '@/core/api';
import { emptyAmounts, type Amounts, type CurrencyRevenue, type RevenueResult } from './org-revenue';
import type { OrgUnit } from './org-rules';

/**
 * Recettes par unité calculées par l'API HEALTH (connecté). Le serveur renvoie, par devise, les montants PROPRES à chaque unité (identifiant
 * CERO ID CORE) et un « non réparti » ; l'arbre vient de CORE : le cumul vers le haut se fait ici. Une unité inconnue de la structure lue
 * (supprimée dans CORE, par exemple) passe en « non réparti » : rien n'est perdu et la somme reste exacte.
 */
export interface RawCurrencyRevenue {
  currency: string;
  own: Record<string, Amounts>;
  none: Amounts;
  grand: Amounts;
  basis: { live: number; none: number };
}

const plus = (a: Amounts, b: Amounts): Amounts => ({ invoiced: a.invoiced + b.invoiced, collected: a.collected + b.collected });

export function revenueFromApi(raw: readonly RawCurrencyRevenue[], units: readonly OrgUnit[]): RevenueResult {
  const known = new Set(units.map((u) => u.id));
  const children = new Map<string | null, string[]>();
  for (const u of units) {
    const parent = u.parentId !== null && known.has(u.parentId) ? u.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), u.id]);
  }
  const currencies = raw.map((c): CurrencyRevenue => {
    const own: Record<string, Amounts> = {};
    let none = { ...(c.none ?? emptyAmounts()) };
    for (const [id, a] of Object.entries(c.own ?? {})) {
      if (known.has(id)) own[id] = { ...a };
      else none = plus(none, a);
    }
    const total: Record<string, Amounts> = {};
    const roll = (id: string, guard: Set<string>): Amounts => {
      if (guard.has(id)) return emptyAmounts();
      let acc = { ...(own[id] ?? emptyAmounts()) };
      for (const child of children.get(id) ?? []) acc = plus(acc, roll(child, new Set([...guard, id])));
      total[id] = acc;
      return acc;
    };
    let grand = { ...none };
    for (const rootId of children.get(null) ?? []) grand = plus(grand, roll(rootId, new Set()));
    return { currency: c.currency, own, total, none, grand, basis: { snapshot: 0, live: c.basis?.live ?? 0, none: c.basis?.none ?? 0 } };
  });
  currencies.sort((a, b) => b.grand.invoiced - a.grand.invoiced || a.currency.localeCompare(b.currency));
  return { currencies };
}

export const apiRevenue = {
  async get(range: { from: string; to: string }): Promise<RawCurrencyRevenue[]> {
    const res = await healthClient.get<{ currencies?: RawCurrencyRevenue[] }>('/structure-revenue', { params: { from: range.from, to: range.to } });
    return ((res.data ?? {}) as { currencies?: RawCurrencyRevenue[] }).currencies ?? [];
  },
};

