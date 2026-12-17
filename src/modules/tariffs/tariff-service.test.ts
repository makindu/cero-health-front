import { describe, expect, it } from 'vitest';
import type { LocalContext } from '@/core/local/context';
import { createMemoryDatabase } from '@/core/local/memory-database';
import { runUnit } from '@/core/local/unit-of-work';
import { createFinanceService, type FinanceDeps, type PatientRef } from '../finance/finance-service';

const civil = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const PATIENTS: Record<string, Partial<PatientRef>> = {
  'DEMO-P-001': { categoryId: 'CAT_B', birthDate: '1990-01-01' },
  'DEMO-P-007': { categoryId: 'CAT_D', birthDate: '1990-01-01' },
  'DEMO-P-008': { categoryId: 'CAT_D', birthDate: '2018-03-03' },
  'DEMO-P-009': { birthDate: '1985-05-05' },
  'DEMO-P-002': { categoryId: 'CAT_B', birthDate: '1980-02-02' },
};

function setup(denied: string[] = []) {
  const db = createMemoryDatabase();
  const state = { now: new Date(2026, 11, 18, 10, 0, 0), n: 0 };
  const ctx = (): LocalContext => ({ facilityId: 'F1', actor: { id: 'u-admin', name: 'Admin' } });
  const deps: FinanceDeps = {
    run: (fn) => runUnit(fn, { db: async () => db, context: ctx, now: () => state.now }),
    require: (p) => { if (denied.includes(p)) throw new Error(`forbidden:${p}`); },
    patient: async (_u, id) => (PATIENTS[id] ? { id, fullName: `Patient ${id}`, ...PATIENTS[id] } : undefined),
    newId: (prefix) => `${prefix}-${++state.n}`,
    day: civil,
  };
  const svc = createFinanceService(deps);
  const idOf = async (code: string) => (await svc.snapshot()).catalog.find((c) => c.code === code)!.id;
  const bill = async (patientId: string, code: string, quantity = 1, extra: object = {}) =>
    (await svc.createInvoice({ patientId, lines: [{ itemId: await idOf(code), quantity }], ...extra })).invoice.totals.billable;
  return { svc, idOf, bill };
}

const HOSP = { code: 'HOSP-001', label: 'Hospitalisation / jour', category: 'hospitalization' as const, price: 400, unit: 'jour' };

describe('grille de tarifs dans la facturation', () => {
  it('le prix suit la catégorie du patient ; sans règle applicable, le prix du catalogue', async () => {
    const { svc, bill } = setup();
    const res = await svc.importTariffs({ items: [HOSP], rules: [
      { itemCode: 'HOSP-001', categoryId: 'CAT_B', price: 200, validFrom: '2023-01-01' },
      { itemCode: 'HOSP-001', categoryId: 'CAT_D', price: 350, validFrom: '2023-01-01' },
    ] });
    expect(res).toEqual({ created: 1, updated: 0, rules: 2 });
    expect(await bill('DEMO-P-001', 'HOSP-001', 3)).toBe(600);
    expect(await bill('DEMO-P-007', 'HOSP-001', 3)).toBe(1050);
    expect(await bill('DEMO-P-009', 'HOSP-001', 3)).toBe(1200);
  });

  it('âge : enfant et adulte ont chacun leur prix, un âge reste lié à la date de la prestation', async () => {
    const { svc, bill } = setup();
    await svc.importTariffs({ items: [{ code: 'SRV-001', label: 'Corset', category: 'procedure', price: 5000 }], rules: [
      { itemCode: 'SRV-001', age: 'child', price: 1200, validFrom: '2023-06-28' },
      { itemCode: 'SRV-001', age: 'adult', price: 5000, validFrom: '2023-06-28' },
      { itemCode: 'SRV-001', age: 'child', price: 575, validFrom: '2021-01-01', validTo: '2023-06-27' },
    ] });
    expect(await bill('DEMO-P-008', 'SRV-001')).toBe(1200);
    expect(await bill('DEMO-P-001', 'SRV-001')).toBe(5000);
  });

  it('assuré : le tarif négocié du contrat reste prioritaire sur la grille', async () => {
    const { svc, idOf } = setup();
    await svc.importTariffs({ items: [], rules: [{ itemCode: 'CONS-GEN', categoryId: 'CAT_B', price: 1500, validFrom: '2023-01-01' }] });
    const v = await svc.createInvoice({ patientId: 'DEMO-P-002', lines: [{ itemId: await idOf('CONS-GEN'), quantity: 1 }], primaryCoverageId: 'cov-01' });
    expect(v.invoice.totals.billable).toBe(1800); // tarif négocié d'Alpha, pas 15,00 ni 20,00
    expect(v.invoice.totals.insurer).toBe(1440);
  });

  it('réimporter la même règle la met à jour au lieu de la dupliquer ; la facture déjà émise ne change pas', async () => {
    const { svc, bill } = setup();
    await svc.importTariffs({ items: [HOSP], rules: [{ itemCode: 'HOSP-001', categoryId: 'CAT_B', price: 200, validFrom: '2023-01-01' }] });
    const first = await bill('DEMO-P-001', 'HOSP-001');
    await svc.importTariffs({ items: [], rules: [{ itemCode: 'HOSP-001', categoryId: 'CAT_B', price: 250, validFrom: '2023-01-01' }] });
    expect((await svc.snapshot()).priceRules).toHaveLength(1);
    expect(first).toBe(200);
    expect(await bill('DEMO-P-001', 'HOSP-001')).toBe(250);
    const invoices = (await svc.snapshot()).invoices.map((i) => i.invoice.totals.billable).sort();
    expect(invoices).toEqual([200, 250]);
  });

  it('tout ou rien et droits : règle sur une prestation inconnue, prix nul, période inversée, droit manquant', async () => {
    const { svc } = setup();
    await expect(svc.importTariffs({ items: [HOSP], rules: [{ itemCode: 'NOPE-1', price: 100, validFrom: '2023-01-01' }] })).rejects.toThrow('billing.itemNotFound');
    expect((await svc.snapshot()).catalog.some((c) => c.code === 'HOSP-001')).toBe(false);
    await expect(svc.importTariffs({ items: [{ ...HOSP, price: 0 }], rules: [] })).rejects.toThrow('billing.amountInvalid');
    await expect(svc.importTariffs({ items: [HOSP], rules: [{ itemCode: 'HOSP-001', price: 100, validFrom: '2024-01-01', validTo: '2023-01-01' }] })).rejects.toThrow('billing.periodInvalid');
    await expect(svc.importTariffs({ items: [], rules: [] })).rejects.toThrow('billing.tariffImportSize');
    const denied = setup(['health.billing.configure']);
    await expect(denied.svc.importTariffs({ items: [HOSP], rules: [] })).rejects.toThrow();
  });
});
