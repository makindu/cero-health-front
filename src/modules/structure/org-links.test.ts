import { describe, expect, it } from 'vitest';
import type { LocalContext } from '@/core/local/context';
import { createMemoryDatabase } from '@/core/local/memory-database';
import { runUnit } from '@/core/local/unit-of-work';
import { createFinanceService, type FinanceDeps } from '../finance/finance-service';
import { orgLinksRef, unitResolverIn } from './org-links-ref';
import { orgUnitsRef } from './org-service';
import { revenueByUnit } from './org-revenue';
import { civilDay } from './periods';

function setup() {
  const db = createMemoryDatabase();
  const state = { now: new Date(2026, 10, 14, 10, 0, 0), n: 0 };
  const ctx = (): LocalContext => ({ facilityId: 'F1', actor: { id: 'u-cash', name: 'Caissier démo' } });
  const run: FinanceDeps['run'] = (fn) => runUnit(fn, { db: async () => db, context: ctx, now: () => state.now });
  const deps = (withLinks: boolean): FinanceDeps => ({
    run, require: () => undefined,
    patient: async (_u, id) => (id.startsWith('DEMO-P-') ? { id, fullName: `Patient ${id}` } : undefined),
    newId: (prefix) => `${prefix}-${++state.n}`, day: civilDay,
    ...(withLinks ? { unitFor: unitResolverIn } : {}),
  });
  return { db, run, state, deps };
}

describe('unité enregistrée sur les lignes de facture', () => {
  it("la ligne garde l'unité du moment, même si le rattachement change ensuite", async () => {
    const { run, deps } = setup();
    await run(async (u) => {
      await u.put(orgUnitsRef, { id: 'U-CONS', code: 'CONS', name: 'Consultations', parentId: null, active: true, order: 1 }, { action: 'test' });
      await u.put(orgUnitsRef, { id: 'U-AUTRE', code: 'AUT', name: 'Autre', parentId: null, active: true, order: 2 }, { action: 'test' });
      await u.put(orgLinksRef, { id: 'family:consultation', kind: 'family', key: 'consultation', unitId: 'U-CONS' }, { action: 'test' });
    });
    const svc = createFinanceService(deps(true));
    const item = (await svc.snapshot()).catalog.find((c) => c.code === 'CONS-GEN')!.id;
    const v = await svc.createInvoice({ patientId: 'DEMO-P-001', lines: [{ itemId: item, quantity: 1 }] });
    expect(v.invoice.lines[0]!.unitId).toBe('U-CONS');

    await run((u) => u.put(orgLinksRef, { id: 'family:consultation', kind: 'family', key: 'consultation', unitId: 'U-AUTRE' }, { action: 'test' }));
    const after = await run(async (u) => ({ units: await u.list(orgUnitsRef), links: await u.list(orgLinksRef), invoices: await u.list((await import('../finance/collections')).invoicesRef), ledger: await u.list((await import('../finance/collections')).ledgerRef) }));
    const [r] = revenueByUnit({ ...after, from: '2026-11-01', to: '2026-11-30', dayOf: (iso) => civilDay(new Date(iso)) }).currencies;
    expect(r!.own['U-CONS']!.invoiced).toBeGreaterThan(0);
    expect(r!.own['U-AUTRE']).toBeUndefined();
    expect(r!.basis.snapshot).toBe(1);
  });

  it('sans rattachement, la ligne reste sans unité (et la facturation fonctionne comme avant)', async () => {
    const { deps } = setup();
    const svc = createFinanceService(deps(true));
    const item = (await svc.snapshot()).catalog.find((c) => c.code === 'CONS-GEN')!.id;
    const v = await svc.createInvoice({ patientId: 'DEMO-P-001', lines: [{ itemId: item, quantity: 1 }] });
    expect('unitId' in v.invoice.lines[0]!).toBe(false);
    const plain = createFinanceService(setup().deps(false));
    const item2 = (await plain.snapshot()).catalog.find((c) => c.code === 'CONS-GEN')!.id;
    expect((await plain.createInvoice({ patientId: 'DEMO-P-001', lines: [{ itemId: item2, quantity: 1 }] })).invoice.lines[0]!.unitId).toBeUndefined();
  });
});
