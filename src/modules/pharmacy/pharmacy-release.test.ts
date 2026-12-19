import { describe, expect, it } from 'vitest';
import * as R from './pharmacy-rules';
import type { Dispensation } from './pharmacy-rules';

const line = (i: number) => ({ rxLineIndex: i, rxLabel: `Rx${i}`, itemId: `it${i}`, itemLabel: `Médicament ${i}`, quantity: 2, lots: [] });
const make = (): Dispensation => ({ id: 'd1', number: 'DIS-2026-00001', prescriptionId: 'rx', rxNumber: 'RX-1', patientId: 'p', patientName: 'P', status: 'prepared', lines: [line(0), line(1), line(2)], invoiceId: 'inv', preparedBy: 'ph', preparedAt: 'n' });
const unpaid: R.PaymentGate = { patientBalance: 900, creditAuthorized: false, cancelledInvoice: false };
const code = (fn: () => unknown): string | undefined => { try { fn(); } catch (e) { return (e as R.PharmacyError).code; } };

describe('pharmacie : paiement partiel', () => {
  it('les médicaments réglés partent dans une dispensation débloquée ; les autres restent bloqués', () => {
    const { released, remaining } = R.splitForPayment(make(), [1], { newId: 'd2', newNumber: 'DIS-2026-00002' });
    expect(released.lines.map((l) => l.itemId)).toEqual(['it1']);
    expect(released.lines[0]!.lineRef).toBe('d1:1');
    expect(R.paymentCleared(released, unpaid)).toBe(true);
    expect(remaining!.lines.map((l) => l.itemId)).toEqual(['it0', 'it2']);
    expect(remaining!.lines.map((l) => l.lineRef)).toEqual(['d1:0', 'd1:2']);
    expect(R.paymentCleared(remaining!, unpaid)).toBe(false);
    expect(code(() => R.markDispensed(remaining!, remaining!.lines, { by: 'ph', now: 'n' }, unpaid))).toBe('paymentRequired');
    expect(released.invoiceId).toBe(remaining!.invoiceId);
  });
  it('tout débloquer ne crée pas de seconde dispensation', () => {
    const r = R.splitForPayment(make(), [0, 1, 2], { newId: 'x', newNumber: 'y' });
    expect(r.remaining).toBeNull();
    expect(r.released.id).toBe('d1');
    expect(r.released.released).toBe(true);
  });
  it('refuse sans sélection, ligne inconnue, ou après la remise', () => {
    expect(code(() => R.splitForPayment(make(), [], { newId: 'x', newNumber: 'y' }))).toBe('releaseNothing');
    expect(code(() => R.splitForPayment(make(), [7], { newId: 'x', newNumber: 'y' }))).toBe('unknownLine');
    expect(code(() => R.splitForPayment({ ...make(), status: 'dispensed' }, [0], { newId: 'x', newNumber: 'y' }))).toBe('wrongStatus');
  });
});
