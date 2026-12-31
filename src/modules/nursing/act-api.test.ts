import { describe, expect, it } from 'vitest';
import { actOrderFromApi } from './act-api';
import { administrationFromApi } from './care-api';

describe('actes prescrits du serveur', () => {
  it('traduit une prescription réglée', () => {
    const v = actOrderFromApi({
      id: 7, number: 'ACT-2026-00007', patient_id: 3, consultation_id: 12, status: 'active', note: '', prescribed_at: '2026-12-31T10:00:00Z', prescribed_by: 'Dr A',
      lines: [{ line_no: 1, catalog_item_id: 5, label: 'Pansement', quantity: 2 }], invoice: { id: 9 }, payment_state: 'paid', cleared: true, payment_waived: false, cancellation: null,
    });
    expect(v.order).toMatchObject({ id: '7', patientId: '3', consultationId: '12', status: 'active', invoiceId: '9', prescriber: 'Dr A' });
    expect(v.order.lines).toEqual([{ catalogItemId: '5', code: '', label: 'Pansement', quantity: 2 }]);
    expect(v.paymentState).toBe('paid');
    expect(v.cleared).toBe(true);
  });

  it('une prescription annulée garde son motif ; un état inconnu reste « à payer »', () => {
    const v = actOrderFromApi({ id: 1, status: 'cancelled', payment_state: 'bizarre', cleared: false, cancellation: { at: 'x', by: 'Dr B', reason: 'erreur' }, lines: [] });
    expect(v.order.cancellation).toEqual({ at: 'x', by: 'Dr B', reason: 'erreur' });
    expect(v.paymentState).toBe('unpaid');
    expect(v.cleared).toBe(false);
  });

  it('un acte réalisé est rattaché à sa prescription, pas à une ordonnance', () => {
    const a = administrationFromApi({ id: 4, kind: 'act', order_id: 7, line_no: 2, patient_id: 3, quantity: 1, given_at: 't', given_by: 'Inf' });
    expect(a).toMatchObject({ kind: 'act', rxId: '7', itemIndex: 1 });
    const m = administrationFromApi({ id: 4, kind: 'rx', prescription_id: 8, line_no: 1, patient_id: 3, quantity: 1, given_at: 't', given_by: 'Inf' });
    expect(m.rxId).toBe('8');
    expect(m.kind).toBeUndefined();
    expect(m.id).not.toBe(a.id);
  });
});
