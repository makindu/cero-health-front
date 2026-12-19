import { describe, expect, it } from 'vitest';
import type { LocalContext } from '@/core/local/context';
import { createMemoryDatabase } from '@/core/local/memory-database';
import { runUnit } from '@/core/local/unit-of-work';
import { createFinanceService, type FinanceDeps } from '../finance/finance-service';
import { createLabService } from './lab-service';

const civil = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function setup() {
  const db = createMemoryDatabase();
  const state = { now: new Date(2026, 10, 14, 10, 0, 0), n: 0 };
  const ctx = (): LocalContext => ({ facilityId: 'F1', actor: { id: 'u1', name: 'Agent démo' } });
  const deps: FinanceDeps = {
    run: (fn) => runUnit(fn, { db: async () => db, context: ctx, now: () => state.now }),
    require: () => undefined,
    patient: async (_u, id) => (id.startsWith('DEMO-P-') ? { id, fullName: `Patient ${id}` } : undefined),
    newId: (prefix) => `${prefix}-${++state.n}`,
    day: civil,
  };
  const finance = createFinanceService(deps);
  const lab = createLabService(deps, finance);
  const ids = async (...codes: string[]) => { const c = await lab.catalog(); return codes.map((x) => c.find((i) => i.code === x)!.id); };
  return { lab, finance, ids };
}

describe('laboratoire : paiement partiel et blocage automatique', () => {
  it('seuls les examens couverts par l’encaissement sont débloqués ; les autres restent bloqués', async () => {
    const { lab, finance, ids } = setup();
    const v = await lab.order({ patientId: 'DEMO-P-007', testItemIds: await ids('LAB-NFS', 'LAB-GLY', 'LAB-PALU'), priority: 'routine', clinicalNote: '' });
    const alloc = v.allocation!;
    const share = (c: string) => alloc.lines.find((l) => l.code === c)!.share;
    expect(alloc.available).toBe(0);
    // rien d'encaissé : aucun déblocage possible
    await expect(lab.release({ orderId: v.order.id, codes: ['LAB-GLY'] })).rejects.toThrow('lab.releaseExceedsPaid');

    await finance.recordPayment({ invoiceId: v.order.invoiceId, amount: share('LAB-GLY') + share('LAB-PALU'), method: 'cash', submissionId: 'p1' });
    const refreshed = (await lab.list()).find((x) => x.order.id === v.order.id)!;
    expect(refreshed.allocation!.available).toBe(share('LAB-GLY') + share('LAB-PALU'));
    // NFS dépasse ce qui reste après ces deux : on ne peut pas tout cocher
    await expect(lab.release({ orderId: v.order.id, codes: ['LAB-NFS', 'LAB-GLY'] })).rejects.toThrow('lab.releaseExceedsPaid');

    const released = await lab.release({ orderId: v.order.id, codes: ['LAB-GLY', 'LAB-PALU'] });
    expect(released.order.released).toBe(true);
    expect(released.paymentCleared).toBe(true);
    expect(released.order.tests.map((t) => t.code)).toEqual(['LAB-GLY', 'LAB-PALU']);
    await expect(lab.collect({ orderId: released.order.id, sampleNote: '' })).resolves.toBeTruthy();

    const all = await lab.list();
    const blocked = all.find((x) => x.order.id === v.order.id)!;
    expect(blocked.order.tests.map((t) => t.code)).toEqual(['LAB-NFS']);
    expect(blocked.paymentCleared).toBe(false);
    await expect(lab.collect({ orderId: blocked.order.id, sampleNote: '' })).rejects.toThrow('lab.paymentRequired');
  });

  it('une demande scindée ne peut pas être débloquée deux fois avec le même argent', async () => {
    const { lab, finance, ids } = setup();
    const v = await lab.order({ patientId: 'DEMO-P-007', testItemIds: await ids('LAB-GLY', 'LAB-PALU'), priority: 'routine', clinicalNote: '' });
    const gly = v.allocation!.lines.find((l) => l.code === 'LAB-GLY')!.share;
    await finance.recordPayment({ invoiceId: v.order.invoiceId, amount: gly, method: 'cash', submissionId: 'p2' });
    await lab.release({ orderId: v.order.id, codes: ['LAB-GLY'] });
    const rest = (await lab.list()).find((x) => x.order.id === v.order.id)!;
    expect(rest.allocation!.available).toBe(0);
    await expect(lab.release({ orderId: rest.order.id, codes: ['LAB-PALU'] })).rejects.toThrow('lab.releaseExceedsPaid');
  });

  it('annuler la demande scindée ne ferme pas la facture partagée', async () => {
    const { lab, finance, ids } = setup();
    const v = await lab.order({ patientId: 'DEMO-P-007', testItemIds: await ids('LAB-GLY', 'LAB-PALU'), priority: 'routine', clinicalNote: '' });
    const gly = v.allocation!.lines.find((l) => l.code === 'LAB-GLY')!.share;
    await finance.recordPayment({ invoiceId: v.order.invoiceId, amount: gly, method: 'cash', submissionId: 'p3' });
    await lab.release({ orderId: v.order.id, codes: ['LAB-GLY'] });
    const rest = (await lab.list()).find((x) => x.order.id === v.order.id)!;
    await lab.cancel({ orderId: rest.order.id, reason: 'Patient parti' });
    const snap = await finance.snapshot();
    expect(snap.invoices.find((i) => i.invoice.id === v.order.invoiceId)!.status).not.toBe('cancelled');
  });
});
