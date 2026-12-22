import { decimalsOf } from '@/core/money/money';
import { LOCAL_USERS, type LocalUser } from '../roles';
import { getLocalSession } from '../session';
import { defineCollection, type Unit } from '../unit-of-work';
import { daysAgo, todayIso } from './router';

/** Devise de base de l'établissement fictif et devise locale. */
export const BASE_CURRENCY = 'USD';

/** Identifiant numérique stable d'un utilisateur de démonstration (l'API réelle attend des nombres). */
export const userNumber = (u: LocalUser): number => LOCAL_USERS.findIndex((x) => x.id === u.id) + 1;
export const userByNumber = (n: number): LocalUser | undefined => LOCAL_USERS[n - 1];
export const currentUser = (): LocalUser => getLocalSession().user;

const minorOf = (major: number, currency: string): number => Math.round(major * 10 ** decimalsOf(currency));

// ── Taux de change ───────────────────────────────────────────────────────────────────────────────────────────
export interface FxRow { id: string; base_currency: string; currency: string; rate: string; date: string; set_by_name: string; [k: string]: unknown }
export const FX = defineCollection<FxRow>('fake-fx-rates', [
  { id: 'fx-seed-cdf', base_currency: BASE_CURRENCY, currency: 'CDF', rate: '2800', date: daysAgo(3), set_by_name: 'Données de démonstration' },
  { id: 'fx-seed-eur', base_currency: BASE_CURRENCY, currency: 'EUR', rate: '0.92', date: daysAgo(3), set_by_name: 'Données de démonstration' },
]);

// ── Caisses ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface FundRow { id: string; user_id: number; user_name: string; currency: string; description: string; is_default: boolean; [k: string]: unknown }
export interface MoveRow { id: string; fund_id: string; date: string; type: 'entry' | 'exit'; amount_minor: number; motif: string; at: string;
  /** Mode de paiement d'un encaissement (absent = espèces). */ method?: string;
  /** Faux = écrit dans le livre mais n'augmente pas le solde espèces (mobile money, carte, virement). */ counted?: boolean;
  [k: string]: unknown }

const nameOf = (role: string): { id: number; name: string } => {
  const u = LOCAL_USERS.find((x) => x.role === role)!;
  return { id: userNumber(u), name: u.name };
};
const cashier = nameOf('cashier');
const admin = nameOf('admin');

export const FUNDS = defineCollection<FundRow>('fake-cash-funds', [
  { id: 'fund-cashier-usd', user_id: cashier.id, user_name: cashier.name, currency: 'USD', description: 'Caisse du matin', is_default: true },
  { id: 'fund-cashier-usd-2', user_id: cashier.id, user_name: cashier.name, currency: 'USD', description: 'Caisse de garde', is_default: false },
  { id: 'fund-cashier-cdf', user_id: cashier.id, user_name: cashier.name, currency: 'CDF', description: 'Caisse CDF', is_default: true },
  { id: 'fund-admin-usd', user_id: admin.id, user_name: admin.name, currency: 'USD', description: 'Caisse principale', is_default: true },
]);

const opening = (id: string, fund: string, currency: string, major: number): MoveRow => ({
  id, fund_id: fund, date: daysAgo(5), type: 'entry', amount_minor: minorOf(major, currency), motif: 'Solde d’ouverture (démonstration)', at: `${daysAgo(5)}T08:00:00.000Z`,
});
export const MOVES = defineCollection<MoveRow>('fake-cash-moves', [
  opening('mv-1', 'fund-cashier-usd', 'USD', 500),
  opening('mv-2', 'fund-cashier-usd-2', 'USD', 200),
  opening('mv-3', 'fund-cashier-cdf', 'CDF', 1_400_000),
  opening('mv-4', 'fund-admin-usd', 'USD', 2000),
]);

/** Solde espèces : les écritures « hors solde » (mobile money, carte, virement) sont dans le livre mais ne comptent pas. */
export const balanceOf = (moves: readonly MoveRow[], fundId: string): number =>
  moves.filter((m) => m.fund_id === fundId && m.counted !== false).reduce((s, m) => s + (m.type === 'entry' ? m.amount_minor : -m.amount_minor), 0);

/** Caisse qui paie : la choisie, sinon la caisse par défaut de l'utilisateur dans cette devise. */
export async function fundOf(unit: Unit, userId: number, currency: string, fundId?: string): Promise<FundRow | undefined> {
  const all = (await unit.list(FUNDS)).filter((f) => f.user_id === userId && f.currency === currency);
  return (fundId ? all.find((f) => f.id === fundId) : undefined) ?? all.find((f) => f.is_default) ?? all[0];
}

export async function addMove(unit: Unit, fund: string, type: 'entry' | 'exit', amountMinor: number, motif: string, date = todayIso(), extra: { method?: string; counted?: boolean } = {}): Promise<void> {
  await unit.insert(MOVES, { id: `mv-${unit.now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, fund_id: fund, date, type, amount_minor: amountMinor, motif, at: unit.now.toISOString(), ...extra });
}

// ── Versements et clôtures ──────────────────────────────────────────────────────────────────────────────────
export interface HandoverRow {
  id: string; from_user_id: number; from_user_name: string; date: string; currency: string; declared_minor: number; status: 'pending' | 'accepted' | 'disputed';
  received_by_name: string; received_minor: number | null; difference_minor: number | null; note: string; in_fund_id: string; [k: string]: unknown;
}
export const HANDOVERS = defineCollection<HandoverRow>('fake-handovers');
export interface ClosureRow {
  id: string; user_id: number; user_name: string; date: string; currency: string; entries_minor: number; cash_minor: number; expenses_minor: number;
  expected_minor: number; counted_minor: number; difference_minor: number; note: string; created_at: string; funds: unknown[]; [k: string]: unknown;
}
export const CLOSURES = defineCollection<ClosureRow>('fake-cash-closures');

/** Résultats d'une création déjà traitée (clé d'idempotence) : un rejeu renvoie la même réponse. */
export interface IdemRow { id: string; result: unknown; [k: string]: unknown }
export const IDEM = defineCollection<IdemRow>('fake-idempotency');
