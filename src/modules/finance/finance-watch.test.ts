import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from '@/core/billing/invoice';
import { daysBetween, financeWatch } from './finance-watch';
import type { InvoiceView } from './finance-service';

const view = (id: string, status: InvoiceView['status'], patientBalance: number, orgs: { organizationId: string; outstanding: number; disputed?: number }[] = [], createdAt = '2026-11-10T08:00:00'): InvoiceView =>
  ({
    status,
    invoice: { id, number: `FAC-${id}`, patientName: `Patient ${id}`, currency: 'USD', createdAt },
    balances: { patientBalance, organizations: orgs.map((o) => ({ disputed: 0, ...o })) },
    ledger: [],
  }) as unknown as InvoiceView;
const pay = (id: string, at: string, amount: number, method: 'cash' | 'mobileMoney' = 'cash'): LedgerEntry =>
  ({ id, at, invoiceId: 'x', patientId: 'p', kind: 'payment', currency: 'USD', amount, method, cashier: 'c' }) as LedgerEntry;

describe('surveillance de la caisse', () => {
  const day = '2026-11-14';
  const dayOf = (iso: string) => iso.slice(0, 10);

  it('jours entre deux dates civiles', () => {
    expect(daysBetween('2026-11-10', '2026-11-14')).toBe(4);
    expect(daysBetween('2026-11-14', '2026-11-10')).toBe(0);
  });

  it('impayés patients : seulement les factures vivantes avec un reste dû, les plus anciennes d’abord ; crédit à part', () => {
    const w = financeWatch({
      invoices: [
        view('1', 'awaitingPayment', 500, [], '2026-11-12T08:00:00'),
        view('2', 'partiallyPaid', 300, [], '2026-11-01T08:00:00'),
        view('3', 'paid', 0),
        view('4', 'cancelled', 900),
        view('5', 'creditAuthorized', 700),
        view('6', 'awaitingPayment', 0, [{ organizationId: 'o1', outstanding: 1000 }]),
      ],
      ledger: [], organizations: [], coverages: [], day, dayOf,
    });
    expect(w.unpaid.count).toBe(2);
    expect(w.unpaid.total).toEqual({ USD: 800 });
    expect(w.unpaid.oldest.map((r) => r.invoiceId)).toEqual(['2', '1']);
    expect(w.unpaid.oldest[0]!.days).toBe(13);
    expect(w.credit).toEqual({ count: 1, total: { USD: 700 } });
  });

  it('assureurs redevables : cumul par organisme, litiges distingués, plus gros d’abord', () => {
    const w = financeWatch({
      invoices: [
        view('1', 'awaitingPayment', 0, [{ organizationId: 'a', outstanding: 400, disputed: 100 }, { organizationId: 'b', outstanding: 900 }]),
        view('2', 'partiallyPaid', 0, [{ organizationId: 'a', outstanding: 300 }]),
        view('3', 'paid', 0, [{ organizationId: 'a', outstanding: 0 }]),
      ],
      ledger: [], organizations: [{ id: 'a', name: 'Assur A' }, { id: 'b', name: 'Assur B' }], coverages: [], day, dayOf,
    });
    expect(w.insurers.total).toEqual({ USD: 1600 });
    expect(w.insurers.disputed).toEqual({ USD: 100 });
    expect(w.insurers.rows.map((r) => [r.name, r.outstanding, r.disputed, r.invoices])).toEqual([['Assur B', 900, 0, 1], ['Assur A', 700, 100, 2]]);
  });

  it('encaissé du jour : par mode, hors paiements contrepassés et hors autres jours ; couvertures à valider comptées', () => {
    const w = financeWatch({
      invoices: [],
      ledger: [
        pay('a', '2026-11-14T09:00:00', 500), pay('b', '2026-11-14T10:00:00', 200, 'mobileMoney'), pay('c', '2026-11-14T11:00:00', 100), pay('old', '2026-11-13T11:00:00', 999),
        { ...pay('r', '2026-11-14T12:00:00', 100), kind: 'reversal', reversalOf: 'c' },
        { ...pay('f', '2026-11-14T13:00:00', 50), kind: 'refund' },
      ],
      organizations: [], coverages: [{ status: 'pending' }, { status: 'validated' }], day, dayOf,
    });
    expect(w.today.count).toBe(2);
    expect(w.today.total).toEqual({ USD: 700 });
    expect(w.today.received.map((r) => [r.method, r.amount])).toEqual([['cash', 500], ['mobileMoney', 200]]);
    expect(w.today.refunds).toEqual({ USD: 50 });
    expect(w.coveragesPending).toBe(1);
  });
});
