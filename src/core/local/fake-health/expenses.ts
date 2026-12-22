import { closuresRef } from '@/modules/activity/closure-ref';
import { readSupplyAccount } from '@/modules/expenses/supply-account';
import { runUnit, defineCollection, type Unit } from '../unit-of-work';
import { addMove, balanceOf, currentUser, FUNDS, IDEM, MOVES, userNumber } from './store';
import { conflict, invalid, newId, notFound, ok, paginate, route, daysAgo, todayIso, type FakeRoute } from './router';

interface AccountRow { id: string; name: string; [k: string]: unknown }
export interface ExpenseRow {
  id: string; account_id: number | null; account_name: string; care_unit_id: number | string | null; currency: string; amount_minor: number; motif: string; done_on: string;
  state: 'pending' | 'validated' | 'cancelled'; validated_at: string | null; cancel_reason: string; created_by: string; created_at: string; fund_id: string; [k: string]: unknown;
}

export const ACCOUNTS = defineCollection<AccountRow>('fake-expense-accounts', [
  { id: '1', name: 'Fournitures médicales' }, { id: '2', name: 'Entretien et réparations' }, { id: '3', name: 'Carburant et transport' },
  { id: '4', name: 'Eau et électricité' }, { id: '5', name: 'Frais divers' },
]);
const exp = (id: string, account: number, accountName: string, currency: string, amount: number, motif: string, ago: number, state: ExpenseRow['state']): ExpenseRow => ({
  id, account_id: account, account_name: accountName, care_unit_id: null, currency, amount_minor: amount, motif, done_on: daysAgo(ago), state,
  validated_at: state === 'validated' ? `${daysAgo(ago)}T10:00:00.000Z` : null, cancel_reason: '', created_by: 'Caissier (démo)', created_at: `${daysAgo(ago)}T09:00:00.000Z`, fund_id: '',
});
export const EXPENSES = defineCollection<ExpenseRow>('fake-expenses', [
  exp('exp-1', 1, 'Fournitures médicales', 'USD', 4500, 'Gants et seringues', 4, 'validated'),
  exp('exp-2', 3, 'Carburant et transport', 'USD', 3000, 'Carburant du groupe électrogène', 2, 'validated'),
  exp('exp-3', 5, 'Frais divers', 'USD', 1500, 'Papier et encre pour l’accueil', 1, 'pending'),
  exp('exp-4', 2, 'Entretien et réparations', 'CDF', 4_200_000, 'Réparation de la porte d’entrée', 1, 'pending'),
]);

/** Dépense créée par la réception d'un approvisionnement : même table, même statut « à valider » et mêmes règles de validation que toute autre dépense. */
export async function createSupplyExpense(u: Unit, p: { amountMinor: number; currency: string; motif: string; doneOn: string; careUnitId?: string }): Promise<string> {
  // Catégorie choisie par l'administrateur pour ces dépenses ; sinon la dépense reste à classer par un responsable.
  const account = (await u.list(ACCOUNTS)).find((a) => a.id === readSupplyAccount());
  // La caisse qui paie sera choisie à la VALIDATION par la personne qui valide (elle seule sait de quelle caisse l'argent sort).
  const row: ExpenseRow = {
    id: newId('exp'), account_id: account ? Number(account.id) : null, account_name: account?.name ?? '', care_unit_id: p.careUnitId ?? null, currency: p.currency, amount_minor: p.amountMinor, motif: p.motif,
    done_on: p.doneOn, state: 'pending', validated_at: null, cancel_reason: '', created_by: currentUser().name, created_at: u.now.toISOString(), fund_id: '',
  };
  await u.insert(EXPENSES, row);
  return row.id;
}

/** Un mois clôturé est figé : plus de création, de validation, de classement ni d'annulation de dépense datée de ce mois. */
async function assertOpenMonth(u: Unit, day: string): Promise<void> {
  if (await u.get(closuresRef, day.slice(0, 7))) throw conflict('Ce mois est clôturé : ses dépenses ne peuvent plus être créées, validées, classées ni annulées.');
}

const inRange = (e: ExpenseRow, q: Record<string, unknown>): boolean =>
  (!q.from || e.done_on >= String(q.from)) && (!q.to || e.done_on <= String(q.to)) && (!q.account_id || String(e.account_id) === String(q.account_id)) &&
  (!q.care_unit_id || String(e.care_unit_id) === String(q.care_unit_id));

/**
 * Confidentialité : l'administrateur voit toutes les dépenses ; les autres (le caissier) ne voient que les leurs, celles payées depuis
 * leurs caisses, et les dépenses encore sans caisse (ex. approvisionnement) qu'ils peuvent avoir à valider.
 */
async function visibleTo(u: Unit): Promise<(e: ExpenseRow) => boolean> {
  const me = currentUser();
  if (me.permissions.includes('health.*')) return () => true;
  const mine = new Set((await u.list(FUNDS)).filter((f) => f.user_id === userNumber(me)).map((f) => f.id));
  return (e) => e.created_by === me.name || (e.fund_id !== '' && mine.has(e.fund_id)) || (e.state === 'pending' && e.fund_id === '');
}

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
    const all = await runUnit(async (u) => { const see = await visibleTo(u); return (await u.list(EXPENSES)).filter(see); });
    const q = String(query.q ?? '').trim().toLowerCase();
    const rows = all
      .filter((e) => inRange(e, query) && (!query.status || e.state === query.status) && (q === '' || e.motif.toLowerCase().includes(q)))
      .sort((a, b) => b.done_on.localeCompare(a.done_on) || b.created_at.localeCompare(a.created_at));
    return paginate(rows, query);
  }),

  route('GET', '/expenses/summary', async ({ query }) => {
    const rows = (await runUnit(async (u) => { const see = await visibleTo(u); return (await u.list(EXPENSES)).filter(see); })).filter((e) => inRange(e, query) && e.state !== 'cancelled');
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
      await assertOpenMonth(u, doneOn);
      const account = (await u.list(ACCOUNTS)).find((a) => a.id === String(body.account_id));
      if (!account) throw invalid('account_id', 'Catégorie inconnue.');
      // Une dépense sort TOUJOURS d'une caisse du demandeur, dans la devise de la dépense : aucune caisse = refus ; plusieurs = choix obligatoire.
      const mine = (await u.list(FUNDS)).filter((f) => f.user_id === userNumber(currentUser()) && f.currency === currency);
      if (mine.length === 0) throw invalid('fund_id', `Vous n’avez aucune caisse en ${currency} : cette dépense ne peut pas être enregistrée.`);
      const fund = body.fund_id ? mine.find((f) => f.id === String(body.fund_id)) : mine.length === 1 ? mine[0] : undefined;
      if (!fund) throw invalid('fund_id', body.fund_id ? 'Cette caisse ne vous est pas affectée dans cette devise.' : 'Précisez la caisse qui paie.');
      const row: ExpenseRow = {
        id: newId('exp'), account_id: Number(account.id), account_name: account.name, care_unit_id: body.care_unit_id ? (Number.isNaN(Number(body.care_unit_id)) ? String(body.care_unit_id) : Number(body.care_unit_id)) : null, currency, amount_minor: amount,
        motif: String(body.motif).trim(), done_on: doneOn, state: 'pending', validated_at: null, cancel_reason: '', created_by: currentUser().name, created_at: u.now.toISOString(), fund_id: fund?.id ?? '',
      };
      await u.insert(EXPENSES, row);
      if (key) await u.insert(IDEM, { id: key, result: row });
      return ok(row);
    });
  }),

  route('POST', '/expenses/:id/validate', ({ path, body }) => runUnit(async (u) => {
    const e = await u.get(EXPENSES, path.id!);
    if (!e) throw notFound('Dépense');
    if (e.state !== 'pending') throw conflict('Seule une dépense en attente peut être validée.');
    await assertOpenMonth(u, e.done_on);
    if (e.account_id === null) throw invalid('account_id', 'Classez la dépense dans une catégorie avant de la valider.');
    // La dépense sort d'une caisse : celle choisie à la création ; sinon (dépense d'approvisionnement) celle de la personne qui valide.
    let fundId = e.fund_id;
    if (!fundId) {
      const mine = (await u.list(FUNDS)).filter((f) => f.user_id === userNumber(currentUser()) && f.currency === e.currency);
      if (mine.length === 0) throw invalid('fund_id', `Vous n’avez aucune caisse en ${e.currency} : vous ne pouvez pas valider cette dépense.`);
      const chosen = body.fund_id ? mine.find((f) => f.id === String(body.fund_id)) : mine.length === 1 ? mine[0] : undefined;
      if (!chosen) throw invalid('fund_id', 'Précisez la caisse qui paie cette dépense.');
      fundId = chosen.id;
    }
    // Jamais de caisse négative.
    if (balanceOf(await u.list(MOVES), fundId) < e.amount_minor) throw invalid('amount_minor', 'Solde de la caisse insuffisant pour valider cette dépense.');
    await addMove(u, fundId, 'exit', e.amount_minor, `Dépense : ${e.motif}`, e.done_on);
    return ok(await u.update(EXPENSES, e.id, (x): ExpenseRow => ({ ...x, fund_id: fundId, state: 'validated', validated_at: u.now.toISOString() })));
  })),

  // Affecte une catégorie à une dépense en attente (ex. dépense créée automatiquement par un approvisionnement).
  route('POST', '/expenses/:id/classify', ({ path, body }) => runUnit(async (u) => {
    const e = await u.get(EXPENSES, path.id!);
    if (!e) throw notFound('Dépense');
    if (e.state !== 'pending') throw conflict('Seule une dépense en attente peut être classée.');
    await assertOpenMonth(u, e.done_on);
    const account = (await u.list(ACCOUNTS)).find((a) => a.id === String(body.account_id));
    if (!account) throw invalid('account_id', 'Catégorie inconnue.');
    return ok(await u.update(EXPENSES, e.id, (x): ExpenseRow => ({ ...x, account_id: Number(account.id), account_name: account.name })));
  })),

  route('POST', '/expenses/:id/cancel', ({ path, body }) => runUnit(async (u) => {
    const reason = String(body.reason ?? '').trim();
    if (reason === '') throw invalid('reason', 'Le motif d’annulation est obligatoire.');
    const e = await u.get(EXPENSES, path.id!);
    if (!e) throw notFound('Dépense');
    if (e.state !== 'pending') throw conflict('Seule une dépense en attente peut être annulée.');
    await assertOpenMonth(u, e.done_on);
    return ok(await u.update(EXPENSES, e.id, (x): ExpenseRow => ({ ...x, state: 'cancelled', cancel_reason: reason })));
  })),
];
