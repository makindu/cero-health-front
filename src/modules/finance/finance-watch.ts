import type { LedgerEntry, PaymentMethod } from '@/core/billing/invoice';
import type { Organization, PatientCoverage } from '@/core/pricing/types';
import type { InvoiceView } from './finance-service';

/** Montants par devise (unités mineures) : on n'additionne jamais deux devises différentes. */
export type Amounts = Record<string, number>;

export interface UnpaidRow { invoiceId: string; number: string; patientName: string; currency: string; balance: number; days: number }
export interface InsurerRow { organizationId: string; name: string; currency: string; outstanding: number; disputed: number; invoices: number }
export interface ReceivedRow { method: PaymentMethod; currency: string; amount: number }

/** Ce que la caisse doit surveiller : reste à encaisser, assureurs redevables, encaissements du jour. */
export interface FinanceWatch {
  /** `partial` : le total ne couvre que les factures les plus récentes (très grand nombre de factures ouvertes). */
  unpaid: { count: number; total: Amounts; oldest: UnpaidRow[]; partial?: boolean };
  /** Factures dont le crédit a été autorisé : le patient est parti sans payer, à suivre. */
  credit: { count: number; total: Amounts };
  insurers: { total: Amounts; disputed: Amounts; rows: InsurerRow[] };
  today: { count: number; total: Amounts; received: ReceivedRow[]; refunds: Amounts };
  /** Couvertures d'assurance en attente de validation. */
  coveragesPending: number;
}

const add = (into: Amounts, currency: string, amount: number): void => { into[currency] = (into[currency] ?? 0) + amount; };

/** Nombre de jours entre deux jours civils AAAA-MM-JJ (jamais négatif). */
export function daysBetween(from: string, to: string): number {
  const ms = (d: string): number => { const [y, m, j] = d.split('-').map(Number); return Date.UTC(y!, (m ?? 1) - 1, j ?? 1); };
  return Math.max(0, Math.round((ms(to) - ms(from)) / 86_400_000));
}

export function financeWatch(input: {
  invoices: readonly InvoiceView[];
  ledger: readonly LedgerEntry[];
  organizations: readonly Pick<Organization, 'id' | 'name'>[];
  coverages: readonly Pick<PatientCoverage, 'status'>[];
  /** Jour civil du jour (AAAA-MM-JJ). */
  day: string;
  /** Jour civil d'un instant ISO. */
  dayOf: (iso: string) => string;
  limit?: number;
}): FinanceWatch {
  const limit = input.limit ?? 5;
  const names = new Map(input.organizations.map((o) => [o.id, o.name]));
  const unpaidRows: UnpaidRow[] = [];
  const unpaidTotal: Amounts = {};
  const creditTotal: Amounts = {};
  let credit = 0;
  const orgs = new Map<string, InsurerRow>();
  const insurerTotal: Amounts = {};
  const disputedTotal: Amounts = {};

  for (const v of input.invoices) {
    if (v.status === 'cancelled' || v.status === 'draft') continue;
    const { invoice, balances } = v;
    if (balances.patientBalance > 0) {
      if (v.status === 'creditAuthorized') { credit += 1; add(creditTotal, invoice.currency, balances.patientBalance); }
      else {
        unpaidRows.push({ invoiceId: invoice.id, number: invoice.number, patientName: invoice.patientName, currency: invoice.currency, balance: balances.patientBalance, days: daysBetween(input.dayOf(invoice.createdAt), input.day) });
        add(unpaidTotal, invoice.currency, balances.patientBalance);
      }
    }
    for (const o of balances.organizations) {
      if (o.outstanding <= 0) continue;
      add(insurerTotal, invoice.currency, o.outstanding);
      if (o.disputed > 0) add(disputedTotal, invoice.currency, o.disputed);
      const key = `${o.organizationId}|${invoice.currency}`;
      const row = orgs.get(key) ?? { organizationId: o.organizationId, name: names.get(o.organizationId) ?? o.organizationId, currency: invoice.currency, outstanding: 0, disputed: 0, invoices: 0 };
      row.outstanding += o.outstanding; row.disputed += o.disputed; row.invoices += 1;
      orgs.set(key, row);
    }
  }

  const reversed = new Set(input.ledger.filter((e) => e.kind === 'reversal' && e.reversalOf).map((e) => e.reversalOf as string));
  const todayTotal: Amounts = {};
  const refunds: Amounts = {};
  const received = new Map<string, ReceivedRow>();
  let count = 0;
  for (const e of input.ledger) {
    if (reversed.has(e.id) || input.dayOf(e.at) !== input.day) continue;
    if (e.kind === 'refund') add(refunds, e.currency, e.amount);
    if (e.kind !== 'payment') continue;
    count += 1;
    add(todayTotal, e.currency, e.amount);
    const method = e.method ?? 'cash';
    const key = `${method}|${e.currency}`;
    const row = received.get(key) ?? { method, currency: e.currency, amount: 0 };
    row.amount += e.amount;
    received.set(key, row);
  }

  return {
    unpaid: { count: unpaidRows.length, total: unpaidTotal, oldest: unpaidRows.sort((a, b) => b.days - a.days || b.balance - a.balance).slice(0, limit) },
    credit: { count: credit, total: creditTotal },
    insurers: { total: insurerTotal, disputed: disputedTotal, rows: [...orgs.values()].sort((a, b) => b.outstanding - a.outstanding).slice(0, limit) },
    today: { count, total: todayTotal, received: [...received.values()].sort((a, b) => b.amount - a.amount), refunds },
    coveragesPending: input.coverages.filter((c) => c.status === 'pending').length,
  };
}
