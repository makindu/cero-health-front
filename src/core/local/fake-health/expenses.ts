import { runUnit, defineCollection } from '../unit-of-work';
import { addMove, balanceOf, currentUser, fundOf, IDEM, MOVES, userNumber } from './store';
import { conflict, invalid, newId, notFound, ok, paginate, route, daysAgo, todayIso, type FakeRoute } from './router';

interface AccountRow { id: string; name: string; [k: string]: unknown }
interface ExpenseRow {
  id: string; account_id: number; account_name: string; care_unit_id: number | null; currency: string; amount_minor: number; motif: string; done_on: string;
  state: 'pending' | 'validated' | 'cancelled'; validated_at: string | null; cancel_reason: string; created_by: string; created_at: string; fund_id: string; [k: string]: unknown;
}

const ACCOUNTS = defineCollection<AccountRow>('fake-expense-accounts', [
  { id: '1', name: 'Fournitures médicales' }, { id: '2', name: 'Entretien et réparations' }, { id: '3', name: 'Carburant et transport' },
  { id: '4', name: 'Eau et électricité' }, { id: '5', name: 'Frais divers' },
]);
const exp = (id: string, account: number, accountName: string, currency: string, amount: number, motif: string, ago: number, state: ExpenseRow['state']): ExpenseRow => ({
  id, account_id: account, account_name: accountName, care_unit_id: null, currency, amount_minor: amount, motif, done_on: daysAgo(ago), state,
  validated_at: state === 'validated' ? `${daysAgo(ago)}T10:00:00.000Z` : null, cancel_reason: '', created_by: 'Caissier (démo)', created_at: `${daysAgo(ago)}T09:00:00.000Z`, fund_id: '',
});
const EXPENSES = defineCollection<ExpenseRow>('fake-expenses', [
  exp('exp-1', 1, 'Fournitures médicales', 'USD', 4500, 'Gants et seringues', 4, 'validated'),
  exp('exp-2', 3, 'Carburant et transport', 'USD', 3000, 'Carburant du groupe électrogène', 2, 'validated'),
  exp('exp-3', 5, 'Frais divers', 'USD', 1500, 'Papier et encre pour l’accueil', 1, 'pending'),
  exp('exp-4', 2, 'Entretien et réparations', 'CDF', 4_200_000, 'Réparation de la porte d’entrée', 1, 'pending'),
]);

const inRange = (e: ExpenseRow, q: Record<string, unknown>): boolean =>
  (!q.from || e.done_on >= String(q.from)) && (!q.to || e.done_on <= String(q.to)) && (!q.account_id || String(e.account_id) === String(q.account_id)) &&
  (!q.care_unit_id || String(e.care_unit_id) === String(q.care_unit_id));

export const expenseRoutes: FakeRoute[] = [
  route('GET', '/expense-accounts', async () => ok(await runUnit((u) => u.list(ACCOUNTS)))),

  route('POST', '/expense-accounts', async ({ body }) => {
    const name = String(body.name ?? '').trim();
    if (name === '') throw invalid('name', 'Le nom est obligatoire.');
    return runUnit(async (u) => {
      const all = await u.list(ACCOUNTS);
      if (all.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw invalid('name', 'Cette catégorie existe déjà.');
      const row = { id: String(Math.max(0, ...all.map((a) => Number(a.id))) + 1), name };
      await u.insert(ACCOUNTS, row);
      return ok(row);
    });
  }),

  route('GET', '/expenses', async ({ query }) => {
    const all = await runUnit((u) => u.list(EXPENSES));
    const q = String(query.q ?? '').trim().toLowerCase();
    const rows = all
      .filter((e) => inRange(e, query) && (!query.status || e.state === query.status) && (q === '' || e.motif.toLowerCase().includes(q)))
      .sort((a, b) => b.done_on.localeCompare(a.done_on) || b.created_at.localeCompare(a.created_at));
    return paginate(rows, query);
  }),

  route('GET', '/expenses/summary', async ({ query }) => {
    const rows = (await runUnit((u) => u.list(EXPENSES))).filter((e) => inRange(e, query) && e.state !== 'cancelled');
    const by = new Map<string, { pending_minor: number; validated_minor: number }>();
    for (const e of rows) {
      const t = by.get(e.currency) ?? { pending_minor: 0, validated_minor: 0 };
      if (e.state === 'validated') t.validated_minor += e.amount_minor; else t.pending_minor += e.amount_minor;
      by.set(e.currency, t);
    }
    return ok({ from: query.from ?? '', to: query.to ?? '', count: rows.length, currencies: [...by].map(([currency, t]) => ({ currency, ...t, total_minor: t.pending_minor + t.validated_minor })) });
  }),

  route('POST', '/expenses', async ({ body, headers }) => {
    const key = headers['idempotency-key'];
    const amount = Number(body.amount_minor);
    const currency = String(body.currency ?? '').toUpperCase();
    if (!Number.isInteger(amount) || amount <= 0) throw invalid('amount_minor', 'Le montant doit être positif.');
    if (String(body.motif ?? '').trim() === '') throw invalid('motif', 'Le motif est obligatoire.');
    if (currency === '') throw invalid('currency', 'La devise est obligatoire.');
    const doneOn = String(body.done_on ?? todayIso());
    if (doneOn > todayIso()) throw invalid('done_on', 'La date ne peut pas être dans le futur.');
    return runUnit(async (u) => {
      if (key) { const seen = (await u.list(IDEM)).find((r) => r.id === key); if (seen) return ok(seen.result); }
      const account = (await u.list(ACCOUNTS)).find((a) => a.id === String(body.account_id));
      if (!account) throw invalid('account_id', 'Catégorie inconnue.');
      const fund = await fundOf(u, userNumber(currentUser()), currency, body.fund_id ? String(body.fund_id) : undefined);
      const row: ExpenseRow = {
        id: newId('exp'), account_id: Number(account.id), account_name: account.name, care_unit_id: body.care_unit_id ? Number(body.care_unit_id) : null, currency, amount_minor: amount,
        motif: String(body.motif).trim(), done_on: doneOn, state: 'pending', validated_at: null, cancel_reason: '', created_by: currentUser().name, created_at: u.now.toISOString(), fund_id: fund?.id ?? '',
      };
      await u.insert(EXPENSES, row);
      if (key) await u.insert(IDEM, { id: key, result: row });
      return ok(row);
    });
  }),

  route('POST', '/expenses/:id/validate', ({ path }) => runUnit(async (u) => {
    const e = await u.get(EXPENSES, path.id!);
    if (!e) throw notFound('Dépense');
    if (e.state !== 'pending') throw conflict('Seule une dépense en attente peut être validée.');
    // Jamais de caisse négative : la dépense validée sort de la caisse qui paie.
    if (e.fund_id) {
      const balance = balanceOf(await u.list(MOVES), e.fund_id);
      if (balance < e.amount_minor) throw invalid('amount_minor', 'Solde de la caisse insuffisant pour valider cette dépense.');
      await addMove(u, e.fund_id, 'exit', e.amount_minor, `Dépense : ${e.motif}`, e.done_on);
    }
    return ok(await u.update(EXPENSES, e.id, (x): ExpenseRow => ({ ...x, state: 'validated', validated_at: u.now.toISOString() })));
  })),

  route('POST', '/expenses/:id/cancel', ({ path, body }) => runUnit(async (u) => {
    const reason = String(body.reason ?? '').trim();
    if (reason === '') throw invalid('reason', 'Le motif d’annulation est obligatoire.');
    const e = await u.get(EXPENSES, path.id!);
    if (!e) throw notFound('Dépense');
    if (e.state !== 'pending') throw conflict('Seule une dépense en attente peut être annulée.');
    return ok(await u.update(EXPENSES, e.id, (x): ExpenseRow => ({ ...x, state: 'cancelled', cancel_reason: reason })));
  })),
];
