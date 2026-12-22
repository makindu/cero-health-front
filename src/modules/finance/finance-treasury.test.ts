import { describe, expect, it } from 'vitest';
import type { LocalContext } from '@/core/local/context';
import { createMemoryDatabase } from '@/core/local/memory-database';
import { runUnit } from '@/core/local/unit-of-work';
import { createFinanceService, type FinanceDeps, type TreasuryPort } from './finance-service';

const civil = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Caisse factice : journalise les appels ; refuse quand `none` (le caissier n'a aucune caisse). */
function setup(none = false) {
  const db = createMemoryDatabase();
  const state = { now: new Date(2026, 10, 14, 10, 0, 0), n: 0 };
  const calls: string[] = [];
  const treasury: TreasuryPort = {
    receive: async (_u, i) => { if (none) throw new Error('billing.noFund'); calls.push(`in:${i.amount}:${i.method}:${i.fundId ?? '-'}`); return { fundId: i.fundId ?? 'F-default', tenderCurrency: i.tenderCurrency ?? i.currency, tenderMinor: i.tenderCurrency ? i.amount * 100 : i.amount }; },
    payOut: async (_u, i) => { calls.push(`out:${i.amount}`); return { fundId: i.fundId ?? 'F-default', tenderCurrency: i.currency, tenderMinor: i.amount }; },
    undo: async (_u, original) => { calls.push(`undo:${original.id}`); },
  };
  const ctx = (): LocalContext => ({ facilityId: 'F1', actor: { id: 'u', name: 'Caissier démo' } });
  const deps: FinanceDeps = {
    run: (fn) => runUnit(fn, { db: async () => db, context: ctx, now: () => state.now }),
    require: () => undefined,
    patient: async (_u, id) => (id.startsWith('DEMO-P-') ? { id, fullName: id } : undefined),
    newId: (p) => `${p}-${++state.n}`,
    day: civil,
    treasury,
  };
  const svc = createFinanceService(deps);
  const invoice = async () => {
    const cat = (await svc.snapshot()).catalog;
    return svc.createInvoice({ patientId: 'DEMO-P-007', lines: [{ itemId: cat.find((c) => c.code === 'CONS-GEN')!.id, quantity: 1 }] });
  };
  return { svc, calls, invoice };
}

describe('facturation ↔ caisses', () => {
  it('un encaissement écrit dans la caisse choisie et garde la trace sur l’écriture', async () => {
    const { svc, calls, invoice } = setup();
    const v = await invoice();
    const paid = await svc.recordPayment({ invoiceId: v.invoice.id, amount: 500, method: 'cash', submissionId: 'a', fundId: 'F-2' });
    expect(calls).toEqual(['in:500:cash:F-2']);
    expect(paid.ledger.at(-1)).toMatchObject({ fundId: 'F-2', tenderMinor: 500 });
  });

  it('paiement dans une autre devise : la somme reçue par la caisse est enregistrée à côté du montant imputé', async () => {
    const { svc, invoice } = setup();
    const v = await invoice();
    const paid = await svc.recordPayment({ invoiceId: v.invoice.id, amount: 500, method: 'cash', submissionId: 'a', tenderCurrency: 'CDF' });
    expect(paid.ledger.at(-1)).toMatchObject({ amount: 500, tenderCurrency: 'CDF', tenderMinor: 50000 });
    expect(paid.balances.patientPaid).toBe(500);
  });

  it('sans caisse : l’opération est refusée et rien n’est écrit dans le grand livre', async () => {
    const { svc, invoice } = setup(true);
    const v = await invoice();
    await expect(svc.recordPayment({ invoiceId: v.invoice.id, amount: 500, method: 'cash', submissionId: 'a' })).rejects.toThrow('billing.noFund');
    expect((await svc.snapshot()).ledger).toHaveLength(0);
  });

  it('la contrepassation défait l’opération dans la caisse d’origine', async () => {
    const { svc, calls, invoice } = setup();
    const v = await invoice();
    const paid = await svc.recordPayment({ invoiceId: v.invoice.id, amount: 500, method: 'cash', submissionId: 'a' });
    await svc.reversePayment({ entryId: paid.ledger.at(-1)!.id, reason: 'Erreur', submissionId: 'r' });
    expect(calls.at(-1)).toMatch(/^undo:pay-a/);
  });

  it('un remboursement sort de la caisse', async () => {
    const { svc, calls, invoice } = setup();
    const v = await invoice();
    await svc.recordPayment({ invoiceId: v.invoice.id, amount: 500, method: 'cash', submissionId: 'a' });
    await svc.refund({ invoiceId: v.invoice.id, amount: 200, method: 'cash', reason: 'Trop perçu', submissionId: 'f' });
    expect(calls.at(-1)).toBe('out:200');
  });
});
