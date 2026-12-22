import { runUnit, type Unit } from '../unit-of-work';
import { conflict, invalid, newId, notFound, ok, paginate, route, todayIso, type FakeRoute } from './router';
import { addMove, balanceOf, CLOSURES, currentUser, FUNDS, fundOf, HANDOVERS, IDEM, MOVES, userByNumber, userNumber, type FundRow, type HandoverRow, type MoveRow } from './store';

const asFund = (f: FundRow, moves: readonly MoveRow[]) => ({ ...f, balance_minor: balanceOf(moves, f.id) });
const rangeOf = (q: Record<string, unknown>) => (m: MoveRow) => (!q.from || m.date >= String(q.from)) && (!q.to || m.date <= String(q.to));

/** Activité d'une journée d'un utilisateur, par devise : entrées, sorties et attendu (solde de ses caisses). */
async function dayOf(u: Unit, userId: number, date: string) {
  const funds = (await u.list(FUNDS)).filter((f) => f.user_id === userId);
  const moves = await u.list(MOVES);
  const closures = new Map((await u.list(CLOSURES)).filter((c) => c.user_id === userId && c.date === date).map((c) => [c.currency, c] as const));
  const byCurrency = new Map<string, FundRow[]>();
  for (const f of funds) byCurrency.set(f.currency, [...(byCurrency.get(f.currency) ?? []), f]);
  return [...byCurrency].map(([currency, list]) => {
    const dayMoves = moves.filter((m) => list.some((f) => f.id === m.fund_id) && m.date === date && m.counted !== false);
    const entries = dayMoves.filter((m) => m.type === 'entry').reduce((s, m) => s + m.amount_minor, 0);
    const expenses = dayMoves.filter((m) => m.type === 'exit').reduce((s, m) => s + m.amount_minor, 0);
    const expected = list.reduce((s, f) => s + balanceOf(moves, f.id), 0);
    return {
      currency, entries_minor: entries, cash_minor: entries, expenses_minor: expenses, expected_minor: expected, by_method: { cash: entries }, closed: closures.has(currency),
      ...(closures.has(currency) ? { closure: { counted_minor: closures.get(currency)!.counted_minor, difference_minor: closures.get(currency)!.difference_minor, note: closures.get(currency)!.note } } : {}),
      funds: list.length > 1 ? list.map((f) => ({ fund_id: f.id, label: f.description, entries_minor: 0, cash_minor: 0, expenses_minor: 0, expected_minor: balanceOf(moves, f.id) })) : [],
    };
  });
}

export const fundRoutes: FakeRoute[] = [
  // ── Caisses ───────────────────────────────────────────────────────────────────────────────────────────────
  route('GET', '/cash/my-funds', () => runUnit(async (u) => {
    const me = userNumber(currentUser());
    const moves = await u.list(MOVES);
    return ok((await u.list(FUNDS)).filter((f) => f.user_id === me).map((f) => asFund(f, moves)));
  })),
  route('GET', '/cash/funds', () => runUnit(async (u) => { const moves = await u.list(MOVES); return ok((await u.list(FUNDS)).map((f) => asFund(f, moves))); })),
  route('GET', '/treasury/funds', () => runUnit(async (u) => { const moves = await u.list(MOVES); return ok((await u.list(FUNDS)).map((f) => asFund(f, moves))); })),

  route('POST', '/cash/funds', ({ body }) => runUnit(async (u) => {
    const user = userByNumber(Number(body.user_id));
    const currency = String(body.currency ?? '').toUpperCase();
    if (!user) throw invalid('user_id', 'Choisissez un membre du personnel.');
    if (!/^[A-Z]{3}$/.test(currency)) throw invalid('currency', 'Devise invalide.');
    const mine = (await u.list(FUNDS)).filter((f) => f.user_id === Number(body.user_id) && f.currency === currency);
    const row: FundRow = { id: newId('fund'), user_id: Number(body.user_id), user_name: user.name, currency, description: String(body.description ?? '').trim() || (mine.length === 0 ? 'Caisse principale' : `Caisse ${mine.length + 1}`), is_default: mine.length === 0 };
    await u.insert(FUNDS, row);
    return ok(asFund(row, []));
  })),

  route('PUT', '/cash/funds/:id', ({ path, body }) => runUnit(async (u) => {
    const f = (await u.list(FUNDS)).find((x) => x.id === path.id);
    if (!f) throw notFound('Caisse');
    const user = body.user_id !== undefined ? userByNumber(Number(body.user_id)) : undefined;
    if (body.user_id !== undefined && !user) throw invalid('user_id', 'Membre du personnel inconnu.');
    const next = await u.update(FUNDS, f.id, (x) => ({ ...x, ...(user ? { user_id: Number(body.user_id), user_name: user.name, is_default: false } : {}), ...(body.description !== undefined ? { description: String(body.description) } : {}) }));
    return ok(asFund(next, await u.list(MOVES)));
  })),

  route('GET', '/cash/funds/:id/ledger', ({ path, query }) => runUnit(async (u) => {
    const fund = (await u.list(FUNDS)).find((x) => x.id === path.id);
    if (!fund) throw notFound('Caisse');
    const all = (await u.list(MOVES)).filter((m) => m.fund_id === fund.id).sort((a, b) => a.at.localeCompare(b.at));
    let running = 0;
    const withBalance = all.map((m) => { if (m.counted !== false) running += m.type === 'entry' ? m.amount_minor : -m.amount_minor; return { ...m, balance_minor: running }; });
    const inRange = withBalance.filter(rangeOf(query));
    const before = withBalance.filter((m) => query.from && m.date < String(query.from));
    const openingMinor = before.length ? before[before.length - 1]!.balance_minor : 0;
    const entries = inRange.filter((m) => m.type === 'entry' && m.counted !== false).reduce((s, m) => s + m.amount_minor, 0);
    const exits = inRange.filter((m) => m.type === 'exit' && m.counted !== false).reduce((s, m) => s + m.amount_minor, 0);
    const page = paginate([...inRange].reverse().map((m) => ({ id: m.id, date: m.date, type: m.type, amount_minor: m.amount_minor, motif: m.counted === false ? `${m.motif} — hors solde espèces` : m.motif, balance_minor: m.balance_minor })), query);
    return ok({
      currency: fund.currency, opening_minor: openingMinor, closing_minor: openingMinor + entries - exits, entries_minor: entries, exits_minor: exits, total: page.meta?.total ?? 0, rows: page.data,
      fund: { id: fund.id, description: fund.description, user_id: fund.user_id, user_name: fund.user_name },
    });
  })),

  // ── Clôture de caisse du caissier ────────────────────────────────────────────────────────────────────────
  route('GET', '/cash-closures/pending', () => runUnit(async (u) => {
    const date = todayIso();
    const currencies = (await dayOf(u, userNumber(currentUser()), date)).filter((c) => !c.closed && (c.entries_minor > 0 || c.expenses_minor > 0));
    return ok(currencies.length ? [{ date, is_today: true, currencies }] : []);
  })),
  route('GET', '/cash-closures/preview', ({ query }) => runUnit(async (u) => {
    const date = String(query.date ?? todayIso());
    const currencies = await dayOf(u, userNumber(currentUser()), date);
    return ok({ date, closed: currencies.length > 0 && currencies.every((c) => c.closed), currencies });
  })),
  route('GET', '/cash-closures', ({ query }) => runUnit(async (u) => ok(paginate((await u.list(CLOSURES)).sort((a, b) => b.created_at.localeCompare(a.created_at)), query).data))),
  route('POST', '/cash-closures', ({ body, headers }) => runUnit(async (u) => closeDay(u, body, headers['idempotency-key']))),

  // ── Trésorerie (financière) ──────────────────────────────────────────────────────────────────────────────
  route('POST', '/treasury/closures', ({ body, headers }) => runUnit(async (u) => closeDay(u, body, headers['idempotency-key']))),
  route('GET', '/treasury/closures', ({ query }) => runUnit(async (u) => ok(paginate((await u.list(CLOSURES)).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((c) => ({ id: c.id, user_name: c.user_name, date: c.date, currency: c.currency, handovers_count: 0, handovers_minor: 0, expected_minor: c.expected_minor, counted_minor: c.counted_minor, difference_minor: c.difference_minor, note: c.note })), query).data))),
  route('GET', '/treasury/handovers', ({ query }) => runUnit(async (u) => ok(paginate((await u.list(HANDOVERS)).filter((h) => !query.status || h.status === query.status).sort((a, b) => b.date.localeCompare(a.date)), query).data))),
  route('GET', '/treasury/summary', ({ query }) => runUnit(async (u) => {
    const date = String(query.date ?? todayIso());
    const list = (await u.list(HANDOVERS)).filter((h) => h.date === date);
    const currencies: Record<string, unknown> = {};
    for (const code of new Set(list.map((h) => h.currency))) {
      const mine = list.filter((h) => h.currency === code);
      const sum = (s: HandoverRow['status'], k: 'declared_minor' | 'received_minor') => mine.filter((h) => h.status === s).reduce((t, h) => t + (h[k] ?? 0), 0);
      currencies[code] = {
        pending: mine.filter((h) => h.status === 'pending').length, disputed: mine.filter((h) => h.status === 'disputed').length, accepted: mine.filter((h) => h.status === 'accepted').length,
        declared_minor: mine.reduce((t, h) => t + h.declared_minor, 0), received_minor: sum('accepted', 'received_minor'), expected_minor: sum('accepted', 'received_minor'), closed: false,
      };
    }
    return ok({ date, unsettled: list.filter((h) => h.status !== 'accepted').length, currencies });
  })),
  route('GET', '/treasury/unclosed', () => ok([])),

  route('POST', '/treasury/handovers/:id/accept', ({ path, body }) => runUnit(async (u) => {
    const h = await u.get(HANDOVERS, path.id!);
    if (!h) throw notFound('Versement');
    if (h.status === 'accepted') throw conflict('Ce versement est déjà accepté.');
    const received = Number(body.received_minor);
    if (!Number.isInteger(received) || received < 0) throw invalid('received_minor', 'Le montant reçu est invalide.');
    const fund = await fundOf(u, userNumber(currentUser()), h.currency, body.fund_id ? String(body.fund_id) : undefined);
    if (!fund) throw invalid('fund_id', `Vous n’avez pas de caisse en ${h.currency} : ouvrez-en une dans Administration.`);
    await addMove(u, fund.id, 'entry', received, `Versement de ${h.from_user_name}`, h.date);
    return ok(await u.update(HANDOVERS, h.id, (x): HandoverRow => ({ ...x, status: 'accepted', received_minor: received, difference_minor: received - x.declared_minor, received_by_name: currentUser().name, note: String(body.note ?? x.note), in_fund_id: fund.id })));
  })),
  route('POST', '/treasury/handovers/:id/dispute', ({ path, body }) => runUnit(async (u) => {
    const h = await u.get(HANDOVERS, path.id!);
    if (!h) throw notFound('Versement');
    if (h.status !== 'pending') throw conflict('Seul un versement en attente peut être contesté.');
    if (String(body.note ?? '').trim() === '') throw invalid('note', 'Expliquez la contestation.');
    return ok(await u.update(HANDOVERS, h.id, (x): HandoverRow => ({ ...x, status: 'disputed', note: String(body.note).trim(), received_by_name: currentUser().name })));
  })),
];

/** Clôture du jour : enregistre le comptage, sort l'espèce comptée de la caisse et crée un versement à recevoir par la financière. */
async function closeDay(u: Unit, body: Record<string, unknown>, key?: string) {
  if (key) { const seen = (await u.list(IDEM)).find((r) => r.id === key); if (seen) return ok(seen.result); }
  const me = currentUser();
  const meNumber = userNumber(me);
  const date = String(body.date ?? todayIso());
  const lines = Array.isArray(body.lines) ? (body.lines as Record<string, unknown>[]) : [];
  if (lines.length === 0) throw invalid('lines', 'Aucun montant compté.');
  const day = await dayOf(u, meNumber, date);
  const out: unknown[] = [];
  for (const l of lines) {
    const currency = String(l.currency ?? '').toUpperCase();
    const counted = Number(l.counted_minor);
    const d = day.find((x) => x.currency === currency);
    if (!d) throw invalid('lines', `Aucune caisse en ${currency}.`);
    if (d.closed) throw conflict(`La journée est déjà clôturée en ${currency}.`);
    if (!Number.isInteger(counted) || counted < 0) throw invalid('lines', 'Montant compté invalide.');
    const note = String(body.note ?? '').trim();
    if (counted !== d.expected_minor && note === '') throw invalid('note', 'Un écart exige une explication.');
    const fund = await fundOf(u, meNumber, currency);
    if (fund && counted > 0) await addMove(u, fund.id, 'exit', counted, 'Versement à la financière', date);
    const row = { id: newId('clo'), user_id: meNumber, user_name: me.name, date, currency, entries_minor: d.entries_minor, cash_minor: d.cash_minor, expenses_minor: d.expenses_minor, expected_minor: d.expected_minor, counted_minor: counted, difference_minor: counted - d.expected_minor, note, created_at: u.now.toISOString(), funds: [] };
    await u.insert(CLOSURES, row);
    await u.insert(HANDOVERS, { id: newId('hov'), from_user_id: meNumber, from_user_name: me.name, date, currency, declared_minor: counted, status: 'pending', received_by_name: '', received_minor: null, difference_minor: null, note: '', in_fund_id: '' });
    out.push(row);
  }
  if (key) await u.insert(IDEM, { id: key, result: out });
  return ok(out);
}
