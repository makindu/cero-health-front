import { describe, expect, it } from 'vitest';
import { actCleared, buildActOrder, cancelActOrder, checkLines, nextActNumber, paymentStateOf, type ActPaymentGate } from './act-rules';

const line = { catalogItemId: 'cat-12', code: 'NUR-PANS', label: 'Pansement', quantity: 5 };
const gate = (over: Partial<ActPaymentGate> = {}): ActPaymentGate => ({ waived: false, patientBalance: 700, creditAuthorized: false, cancelledInvoice: false, ...over });

describe('actes prescrits', () => {
  it('numérote par année', () => {
    expect(nextActNumber([], 2026)).toBe('ACT-2026-00001');
    expect(nextActNumber([{ number: 'ACT-2026-00007' }, { number: 'ACT-2025-00099' }], 2026)).toBe('ACT-2026-00008');
  });

  it('refuse une prescription vide, un doublon ou une quantité invalide', () => {
    expect(() => checkLines([])).toThrow();
    expect(() => checkLines([line, line])).toThrow();
    for (const quantity of [0, -1, 1.5, 100]) expect(() => checkLines([{ ...line, quantity }])).toThrow();
    expect(checkLines([line])).toHaveLength(1);
  });

  it('construit une prescription liée à sa consultation et à sa facture', () => {
    const o = buildActOrder({ id: 'a1', number: 'ACT-2026-00001', patientId: 'p1', patientName: 'Test', consultationId: 'c1', lines: [line], note: ' x ', by: 'Médecin', now: '2026-12-18T08:00:00.000Z', invoiceId: 'inv1' });
    expect(o).toMatchObject({ status: 'active', consultationId: 'c1', invoiceId: 'inv1', note: 'x' });
  });

  it("annule seulement avec motif, une seule fois, et jamais si un acte a déjà été fait", () => {
    const o = buildActOrder({ id: 'a1', number: 'ACT-2026-00001', patientId: 'p1', patientName: 'T', lines: [line], note: '', by: 'M', now: 'n', invoiceId: 'i' });
    const ctx = { by: 'M', now: 'n2', reason: 'erreur' };
    expect(() => cancelActOrder(o, { ...ctx, reason: ' ' }, false)).toThrow();
    expect(() => cancelActOrder(o, ctx, true)).toThrow();
    const done = cancelActOrder(o, ctx, false);
    expect(done.status).toBe('cancelled');
    expect(() => cancelActOrder(done, ctx, false)).toThrow();
  });

  it("l'acte est réalisable si payé, dispensé de paiement par la catégorie, ou à crédit ; pas sinon", () => {
    expect(paymentStateOf(gate({ patientBalance: 0 }))).toBe('paid');
    expect(actCleared(gate({ patientBalance: 0 }))).toBe(true);
    expect(actCleared(gate({ waived: true }))).toBe(true);
    expect(actCleared(gate({ creditAuthorized: true }))).toBe(true);
    expect(actCleared(gate())).toBe(false);
    expect(actCleared(gate({ cancelledInvoice: true, patientBalance: 0 }))).toBe(false);
  });
});
