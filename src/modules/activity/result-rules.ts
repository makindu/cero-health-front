/**
 * Résultat par service (règles pures) : recettes (facturé, encaissé — voir `org-revenue`) moins dépenses VALIDÉES, par unité de la structure.
 * Le résultat net = encaissé − dépenses validées. Une unité cumule ses sous-unités ; ce qui n'est rattaché à aucune unité est « non réparti ».
 */
import type { OrgUnit } from '../structure/org-rules';
import { treeRows } from '../structure/org-rules';
import type { RevenueResult } from '../structure/org-revenue';

export interface Money { invoiced: number; collected: number; expenses: number; net: number }
export interface ResultRow extends Money { unitId: string; name: string; code: string; depth: number }
export interface CurrencyResult { currency: string; rows: ResultRow[]; none: Money; grand: Money }
export interface ResultReport { currencies: CurrencyResult[]; /** Dépenses encore « à valider » dans la période : le résultat n'en tient pas compte. */ pendingExpenses: number }
export interface ExpenseLite { unitId: string | null; currency: string; amountMinor: number; state: 'pending' | 'validated' | 'cancelled'; doneOn: string }

const zero = (): Money => ({ invoiced: 0, collected: 0, expenses: 0, net: 0 });
const finish = (m: Money): Money => ({ ...m, net: m.collected - m.expenses });
const add = (a: Money, b: Money): Money => ({ invoiced: a.invoiced + b.invoiced, collected: a.collected + b.collected, expenses: a.expenses + b.expenses, net: 0 });
const any = (m: Money): boolean => m.invoiced !== 0 || m.collected !== 0 || m.expenses !== 0;

export function serviceResult(input: { units: readonly OrgUnit[]; revenue: RevenueResult; expenses: readonly ExpenseLite[]; from: string; to: string }): ResultReport {
  const { units, revenue, from, to } = input;
  const known = new Set(units.map((u) => u.id));
  const inRange = input.expenses.filter((e) => e.doneOn >= from && e.doneOn <= to && e.state !== 'cancelled');
  const pendingExpenses = inRange.filter((e) => e.state === 'pending').length;
  const validated = inRange.filter((e) => e.state === 'validated');
  const currencies = [...new Set([...revenue.currencies.map((c) => c.currency), ...validated.map((e) => e.currency)])].sort();
  const tree = treeRows(units);
  const children = new Map<string | null, string[]>();
  for (const u of units) {
    const parent = u.parentId !== null && known.has(u.parentId) ? u.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), u.id]);
  }
  return {
    pendingExpenses,
    currencies: currencies.map((currency): CurrencyResult => {
      const rev = revenue.currencies.find((c) => c.currency === currency);
      const own = new Map<string, Money>();
      let none = zero();
      for (const id of known) { const r = rev?.own[id]; own.set(id, { invoiced: r?.invoiced ?? 0, collected: r?.collected ?? 0, expenses: 0, net: 0 }); }
      if (rev) none = { invoiced: rev.none.invoiced, collected: rev.none.collected, expenses: 0, net: 0 };
      for (const e of validated) {
        if (e.currency !== currency) continue;
        if (e.unitId !== null && known.has(e.unitId)) own.get(e.unitId)!.expenses += e.amountMinor; else none.expenses += e.amountMinor;
      }
      const total = new Map<string, Money>();
      const roll = (id: string, guard: ReadonlySet<string>): Money => {
        if (guard.has(id)) return zero();
        let acc = { ...own.get(id)! };
        for (const child of children.get(id) ?? []) acc = add(acc, roll(child, new Set([...guard, id])));
        const done = finish(acc);
        total.set(id, done);
        return done;
      };
      let grand = zero();
      for (const root of children.get(null) ?? []) grand = add(grand, roll(root, new Set()));
      grand = finish(add(grand, none));
      const rows = tree.filter((r) => any(total.get(r.unit.id) ?? zero())).map((r): ResultRow => ({ unitId: r.unit.id, name: r.unit.name, code: r.unit.code, depth: r.depth, ...(total.get(r.unit.id) as Money) }));
      return { currency, rows, none: finish(none), grand };
    }),
  };
}

