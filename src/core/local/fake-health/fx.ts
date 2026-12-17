import { decimalsOf } from '@/core/money/money';
import { runUnit } from '../unit-of-work';
import { invalid, newId, ok, route, todayIso, type FakeRoute } from './router';
import { BASE_CURRENCY, currentUser, FX, type FxRow } from './store';

const byRecent = (a: FxRow, b: FxRow): number => b.date.localeCompare(a.date) || b.id.localeCompare(a.id);

/** Dernier taux connu de chaque devise à une date donnée. */
export function latestRates(rows: readonly FxRow[], on: string): Map<string, FxRow> {
  const out = new Map<string, FxRow>();
  for (const r of [...rows].filter((x) => x.date <= on).sort(byRecent)) if (!out.has(r.currency)) out.set(r.currency, r);
  return out;
}

export const fxRoutes: FakeRoute[] = [
  route('GET', '/expense-currencies', async () => {
    const rows = await runUnit((u) => u.list(FX));
    const codes = [...new Set(rows.map((r) => r.currency))].sort();
    return ok([{ code: BASE_CURRENCY, is_default: true }, ...codes.map((code) => ({ code, is_default: false }))]);
  }),

  route('GET', '/exchange-rates', async ({ query }) => {
    const rows = await runUnit((u) => u.list(FX));
    const only = typeof query.currency === 'string' && query.currency !== '' ? query.currency.toUpperCase() : '';
    const keep = (r: FxRow) => only === '' || r.currency === only;
    return ok({
      base: BASE_CURRENCY,
      rates: [...latestRates(rows, todayIso()).values()].filter(keep).sort((a, b) => a.currency.localeCompare(b.currency)),
      history: rows.filter(keep).sort(byRecent).slice(0, 60),
    });
  }),

  route('POST', '/exchange-rates', async ({ body }) => {
    const currency = String(body.currency ?? '').trim().toUpperCase();
    const rate = String(body.rate ?? '').trim().replace(',', '.');
    const date = typeof body.date === 'string' && body.date !== '' ? body.date : todayIso();
    if (!/^[A-Z]{3}$/.test(currency)) throw invalid('currency', 'La devise doit avoir 3 lettres.');
    if (currency === BASE_CURRENCY) throw invalid('currency', `${BASE_CURRENCY} est la devise de base : son taux est toujours 1.`);
    if (!/^\d+(\.\d+)?$/.test(rate) || Number(rate) <= 0) throw invalid('rate', 'Le taux doit être un nombre positif.');
    if (date > todayIso()) throw invalid('date', 'Le taux ne peut pas être daté dans le futur.');
    return runUnit(async (u) => {
      const row: FxRow = { id: newId('fx'), base_currency: BASE_CURRENCY, currency, rate, date, set_by_name: currentUser().name };
      await u.insert(FX, row);
      return ok(row);
    });
  }),

  route('GET', '/exchange-rates/convert', async ({ query }) => {
    const from = String(query.from ?? '').toUpperCase();
    const to = String(query.to ?? '').toUpperCase();
    const amount = Number(query.amount_minor) || 0;
    const on = typeof query.date === 'string' && query.date !== '' ? query.date : todayIso();
    const rates = latestRates(await runUnit((u) => u.list(FX)), on);
    const rateOf = (c: string): number => (c === BASE_CURRENCY ? 1 : Number(rates.get(c)?.rate));
    if (!(rateOf(from) > 0)) throw invalid('from', `Aucun taux pour ${from}.`);
    if (!(rateOf(to) > 0)) throw invalid('to', `Aucun taux pour ${to}.`);
    const major = amount / 10 ** decimalsOf(from) / rateOf(from) * rateOf(to);
    return ok({ amount_minor: Math.round(major * 10 ** decimalsOf(to)), from, to, date: on });
  }),
];
