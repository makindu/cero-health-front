import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});
vi.mock('../administration/data', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { DEMO_USERS: unknown[] }>();
  return { ...original, staffRepo: { list: async () => original.DEMO_USERS } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { orgSource } from '../structure/org-service';
import { stores } from '../stores/store-service';
import { authorizedAmount, estimatedTotal, requestedTotal, validateGrants, validateRequest, validateSupplyReception, withGrants, type SupplyLine } from './supply-rules';
import { supplyBlocks, type SupplyDocLabels } from './supply-doc';
import { supply } from './supply-service';

const ITEM = 'cat-06';
const line = (o: Partial<SupplyLine> = {}): SupplyLine => ({ itemId: 'a', label: 'Gants', unit: 'paire', requested: 10, ...o });

describe('règles des demandes', () => {
  it('valide la demande', () => {
    const ok = { subject: 'Bureau', toStoreId: 's', lines: [{ itemId: 'a', quantity: 2 }] };
    expect(validateRequest(ok, '2026-12-22')).toBeNull();
    expect(validateRequest({ ...ok, subject: ' ' }, '2026-12-22')).toBe('subjectRequired');
    expect(validateRequest({ ...ok, toStoreId: '' }, '2026-12-22')).toBe('storeRequired');
    expect(validateRequest({ ...ok, lines: [] }, '2026-12-22')).toBe('noLines');
    expect(validateRequest({ ...ok, lines: [{ itemId: 'a', quantity: 1 }, { itemId: 'a', quantity: 1 }] }, '2026-12-22')).toBe('duplicateLine');
    expect(validateRequest({ ...ok, lines: [{ itemId: 'a', quantity: 0 }] }, '2026-12-22')).toBe('quantityInvalid');
    expect(validateRequest({ ...ok, neededBy: '2026-12-01' }, '2026-12-22')).toBe('neededByInvalid');
    expect(validateRequest({ ...ok, lines: [{ itemId: 'a', quantity: 2, unitPrice: 150 }] }, '2026-12-22')).toBeNull();
    expect(validateRequest({ ...ok, lines: [{ itemId: 'a', quantity: 2, unitPrice: -1 }] }, '2026-12-22')).toBe('estimateInvalid');
  });
  it('quantités accordées : jamais plus que demandé, au moins une ligne', () => {
    const lines = [line(), line({ itemId: 'b', requested: 4 })];
    expect(validateGrants(lines, { a: { granted: 10, estimate: 5 }, b: { granted: 0 } })).toBeNull();
    expect(validateGrants(lines, { a: { granted: 10 }, b: { granted: 0 } })).toBe('priceRequired');
    expect(validateGrants([line({ estimate: 5 }), line({ itemId: 'b', requested: 4 })], { a: { granted: 10 }, b: { granted: 0 } })).toBeNull();
    expect(validateGrants(lines, { a: { granted: 11, estimate: 5 }, b: { granted: 0 } })).toBe('grantInvalid');
    expect(validateGrants(lines, { a: { granted: 0 }, b: { granted: 0 } })).toBe('nothingGranted');
    expect(validateGrants(lines, { a: { granted: 5, estimate: 5 } })).toBe('grantInvalid');
  });
  it('montant autorisé : saisi, sinon total estimé complet', () => {
    const lines = withGrants([line(), line({ itemId: 'b', requested: 4 })], { a: { granted: 10, estimate: 50 }, b: { granted: 2, estimate: 100 } });
    expect(estimatedTotal(lines)).toEqual({ amount: 700, complete: true });
    expect(authorizedAmount({ lines }, undefined)).toEqual({ amount: 700 });
    expect(authorizedAmount({ lines }, 900)).toEqual({ amount: 900 });
    const partial = [line({ granted: 10 })];
    expect(authorizedAmount({ lines: partial }, undefined)).toEqual({ problem: 'amountRequired' });
    expect(requestedTotal([line({ estimate: 50 }), line({ itemId: 'b', requested: 4, estimate: 100 })])).toEqual({ amount: 900, complete: true });
    expect(requestedTotal([line({ estimate: 50 }), line({ itemId: 'b', requested: 4 })]).complete).toBe(false);
    expect(authorizedAmount({ lines }, 0)).toEqual({ problem: 'amountInvalid' });
  });
  it('réception : lignes accordées, prix obligatoire, plafond du montant autorisé', () => {
    const lines = withGrants([line()], { a: { granted: 10, estimate: 50 } });
    const req = { lines, approved: { by: 'x', byId: 'x', at: 't', authorized: 500 } };
    expect(validateSupplyReception(req, 'L', [{ itemId: 'a', quantity: 10, unitCost: 50 }])).toBeNull();
    expect(validateSupplyReception(req, 'L', [{ itemId: 'a', quantity: 10, unitCost: 51 }])).toBe('overAuthorized');
    expect(validateSupplyReception(req, 'L', [{ itemId: 'a', quantity: 11, unitCost: 1 }])).toBe('overGranted');
    expect(validateSupplyReception(req, 'L', [{ itemId: 'a', quantity: 1 }])).toBe('costRequired');
    expect(validateSupplyReception(req, 'L', [{ itemId: 'z', quantity: 1, unitCost: 1 }])).toBe('itemUnknown');
    expect(validateSupplyReception(req, ' ', [{ itemId: 'a', quantity: 1, unitCost: 0 }])).toBe('lotRequired');
    expect(validateSupplyReception(req, 'L', [{ itemId: 'a', quantity: 3, unitCost: 0 }])).toBeNull();
  });
  it('bon de commande : lignes, total et signatures', () => {
    const L: SupplyDocLabels = {
      title: (n) => `BC ${n}`, money: (m) => `$${(m / 100).toFixed(2)}`, number: String, date: (d) => d, unknown: '—',
      facts: { requester: 'r', service: 's', date: 'd', subject: 'o', neededBy: 'n', destination: 'x', status: 'e', authorized: 'a' },
      headers: ['D', 'Dem', 'Acc', 'PU', 'PT'], total: 'Total', estimated: 'Partiel', status: 'ok', steps: { requested: 'a', checked: 'b', approved: 'c', received: 'd', closed: 'e' }, signature: ['1', '2', '3', '4'], generated: 'g',
    };
    const r = { id: 'x', number: 'DA-2026-0001', status: 'checked' as const, unitName: 'Labo', toStoreId: 's', toStoreName: 'Central', subject: 'Réactifs', lines: withGrants([line()], { a: { granted: 5, estimate: 200 } }), created: { by: 'Nina', byId: 'n', at: '2026-12-22T08:00:00' } };
    const blocks = supplyBlocks(r, L);
    const table = blocks.find((b) => b.kind === 'table');
    expect(table && table.kind === 'table' && table.rows.at(-1)).toEqual(['', '', '', 'Total', '$10.00']);
    expect(blocks.at(-1)).toEqual({ kind: 'signature', labels: ['1', '2', '3', '4'] });
  });
});

describe('circuit complet (mode local)', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => { mockEnv.localMode = true; setLocalDatabaseForTests(createMemoryDatabase()); setLocalUser('local-user-admin'); });

  async function prepare() {
    const unit = await orgSource.createUnit({ code: 'KINE', name: 'Kinésithérapie', parentId: null });
    const store = await stores.saveStore({ code: 'MC', name: 'Magasin central', description: '', unitId: unit.id });
    const pharmacist = (await stores.staff()).find((x) => x.role === 'pharmacist')!;
    await stores.saveMember({ storeId: store.id, staffId: pharmacist.id, rights: ['receive'] });
    for (const role of ['nurse', 'labTech']) await stores.saveMember({ storeId: store.id, staffId: (await stores.staff()).find((x) => x.role === role)!.id, rights: ['count'] });
    return { store, unit };
  }

  it('demander → vérifier → approuver → réceptionner : entre en stock et crée la dépense du service', async () => {
    const { store, unit } = await prepare();
    setLocalUser('local-user-nurse');
    const req = await supply.create({ unitId: unit.id, toStoreId: store.id, subject: 'Matériel de kiné', lines: [{ itemId: ITEM, quantity: 20, unitPrice: 40 }] });
    expect(req.number).toMatch(/^DA-\d{4}-0001$/);
    expect(req.status).toBe('submitted');
    await expect(supply.check({ id: req.id, grants: { [ITEM]: { granted: 20 } } })).rejects.toThrow();
    setLocalUser('local-user-pharmacist');
    await expect(supply.approve({ id: req.id, authorized: 1000 })).rejects.toThrow();
    await supply.check({ id: req.id, grants: { [ITEM]: { granted: 15 } } });
    await expect(supply.check({ id: req.id, grants: { [ITEM]: { granted: 15 } } })).rejects.toMatchObject({ message: 'supply.badStatus' });
    setLocalUser('local-user-cashier');
    const approved = await supply.approve({ id: req.id });
    expect(approved.approved?.authorized).toBe(600);
    setLocalUser('local-user-pharmacist');
    await expect(supply.receive({ id: req.id, lotNumber: 'BL1', lines: [{ itemId: ITEM, quantity: 15, unitCost: 41, expiresAt: '2035-12-31' }] })).rejects.toMatchObject({ message: 'supply.overAuthorized' });
    const done = await supply.receive({ id: req.id, lotNumber: 'BL1', lines: [{ itemId: ITEM, quantity: 15, unitCost: 38, expiresAt: '2035-12-31' }] });
    expect(done.status).toBe('received');
    expect(done.received?.amount).toBe(570);
    const stock = await stores.stock(store.id);
    expect(stock.rows.find((r) => r.itemId === ITEM)?.total).toBe(15);
    const expenses = await supply.expenses({ from: '2000-01-01', to: '2099-12-31' });
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ unitId: unit.id, amountMinor: 570, requestNumber: req.number, state: 'pending' });
    await expect(supply.validateExpense(expenses[0]!.id)).rejects.toThrow();
    setLocalUser('local-user-admin');
    expect((await supply.validateExpense(expenses[0]!.id)).state).toBe('validated');
    await expect(supply.cancelExpense(expenses[0]!.id)).rejects.toMatchObject({ message: 'supply.badStatus' });
    await expect(supply.receive({ id: req.id, lotNumber: 'BL2', lines: [{ itemId: ITEM, quantity: 1, unitCost: 1, expiresAt: null }] })).rejects.toMatchObject({ message: 'supply.badStatus' });
  });

  it('séparation des rôles : l\'approbateur n\'est ni le demandeur ni le vérificateur', async () => {
    const { store, unit } = await prepare();
    setLocalUser('local-user-pharmacist');
    const req = await supply.create({ unitId: unit.id, toStoreId: store.id, subject: 'Pharmacie', lines: [{ itemId: ITEM, quantity: 5 }] });
    await expect(supply.check({ id: req.id, grants: { [ITEM]: { granted: 5 } } })).rejects.toMatchObject({ message: 'supply.selfValidation' });
    setLocalUser('local-user-admin');
    await supply.check({ id: req.id, grants: { [ITEM]: { granted: 5, estimate: 10 } } });
    await expect(supply.approve({ id: req.id })).rejects.toMatchObject({ message: 'supply.sameValidator' });
  });

  it('refus et annulation : motif obligatoire, aucune entrée en stock', async () => {
    const { store, unit } = await prepare();
    setLocalUser('local-user-nurse');
    const a = await supply.create({ unitId: unit.id, toStoreId: store.id, subject: 'A', lines: [{ itemId: ITEM, quantity: 2 }] });
    await expect(supply.cancel({ id: a.id, reason: ' ' })).rejects.toMatchObject({ message: 'supply.reasonRequired' });
    expect((await supply.cancel({ id: a.id, reason: 'Plus nécessaire' })).status).toBe('cancelled');
    const b = await supply.create({ unitId: unit.id, toStoreId: store.id, subject: 'B', lines: [{ itemId: ITEM, quantity: 2 }] });
    await expect(supply.reject({ id: b.id, reason: 'Non' })).rejects.toMatchObject({ message: 'supply.forbidden' });
    setLocalUser('local-user-pharmacist');
    await expect(supply.check({ id: b.id, grants: { [ITEM]: { granted: 2 } } })).rejects.toMatchObject({ message: 'supply.priceRequired' });
    expect((await supply.reject({ id: b.id, reason: 'Déjà en stock' })).status).toBe('rejected');
    expect((await stores.stock(store.id)).rows).toHaveLength(0);
  });

  it('un simple demandeur ne voit que ses demandes ; la pharmacie ne peut pas être destination', async () => {
    const { store, unit } = await prepare();
    setLocalUser('local-user-nurse');
    await supply.create({ unitId: unit.id, toStoreId: store.id, subject: 'Infirmerie', lines: [{ itemId: ITEM, quantity: 2 }] });
    setLocalUser('local-user-labTech');
    expect(await supply.list()).toHaveLength(0);
    await expect(supply.create({ unitId: unit.id, toStoreId: 'store-pharmacy', subject: 'X', lines: [{ itemId: ITEM, quantity: 1 }] })).rejects.toMatchObject({ message: 'supply.pharmacyOwn' });
    const setupNurse = async () => { setLocalUser('local-user-nurse'); return supply.setup(); };
    setLocalUser('local-user-admin');
    const other = await orgSource.createUnit({ code: 'LABO', name: 'Laboratoire', parentId: null });
    const depot2 = await stores.saveStore({ code: 'D2', name: 'Dépôt labo', description: '', unitId: other.id });
    const mine = await setupNurse();
    expect(mine.stores.map((s) => s.id)).toEqual([store.id]);
    expect(mine.units.map((x) => x.id)).toEqual([unit.id]);
    await expect(supply.create({ unitId: other.id, toStoreId: store.id, subject: 'X', lines: [{ itemId: ITEM, quantity: 1 }] })).rejects.toMatchObject({ message: 'supply.forbidden' });
    await expect(supply.create({ unitId: unit.id, toStoreId: depot2.id, subject: 'X', lines: [{ itemId: ITEM, quantity: 1 }] })).rejects.toMatchObject({ message: 'supply.forbidden' });
    // Le droit « demander pour tous » ouvre tous les services et tous les dépôts.
    setLocalUser('local-user-pharmacist');
    const all = await supply.setup();
    expect(all.stores.map((s) => s.id).sort()).toEqual([store.id, depot2.id].sort());
    expect(all.units.map((x) => x.id).sort()).toEqual([unit.id, other.id].sort());
    expect((await supply.create({ unitId: other.id, toStoreId: depot2.id, subject: 'Pour le labo', lines: [{ itemId: ITEM, quantity: 1 }] })).status).toBe('submitted');
    setLocalUser('local-user-labTech');
    await expect(supply.create({ unitId: 'inconnu', toStoreId: store.id, subject: 'X', lines: [{ itemId: ITEM, quantity: 1 }] })).rejects.toMatchObject({ message: 'supply.serviceRequired' });
    setLocalUser('local-user-pharmacist');
    expect(await supply.list()).toHaveLength(2);
  });
});
