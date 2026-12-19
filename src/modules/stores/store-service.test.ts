import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { lotsRef } from '../pharmacy/collections';
import { PHARMACY_STORE_ID, stores as svc } from './store-service';

const ITEM = 'cat-06';
const FAR = '2035-12-31';

async function newStore(code = 'MAG1', name = 'Magasin central') {
  return svc.saveStore({ code, name, description: '', chiefName: '' });
}
const qty = async (storeId: string): Promise<number> => (await svc.stock(storeId)).rows.filter((r) => r.itemId === ITEM).reduce((s, r) => s + r.total, 0);

describe('magasins (mode local)', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => {
    mockEnv.localMode = true;
    setLocalDatabaseForTests(createMemoryDatabase());
    setLocalUser('local-user-admin');
  });

  it('la pharmacie existe d\'office, non modifiable ; les noms et codes sont uniques', async () => {
    const list = await svc.list();
    expect(list[0]!.store.id).toBe(PHARMACY_STORE_ID);
    await expect(svc.saveStore({ id: PHARMACY_STORE_ID, code: 'X', name: 'Autre', description: '', chiefName: '' })).rejects.toMatchObject({ message: 'stores.systemLocked' });
    await newStore();
    await expect(newStore('mag1', 'Autre nom')).rejects.toMatchObject({ message: 'stores.codeTaken' });
    await expect(newStore('MAG2', 'magasin central')).rejects.toMatchObject({ message: 'stores.nameTaken' });
  });

  it('entrée, sortie et fiche de stock : soldes exacts, jamais de stock négatif', async () => {
    const s = await newStore();
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'L1', quantity: 100, expiresAt: FAR });
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'L1', quantity: 20, expiresAt: FAR });
    const lot = (await svc.stock(s.id)).rows[0]!.lots[0]!;
    expect(lot.quantity).toBe(120);
    await expect(svc.issue({ storeId: s.id, lotId: lot.id, quantity: 500, reason: 'lost' })).rejects.toMatchObject({ message: 'stores.insufficient' });
    await expect(svc.issue({ storeId: s.id, lotId: lot.id, quantity: 5, reason: '' })).rejects.toMatchObject({ message: 'stores.reasonRequired' });
    await svc.issue({ storeId: s.id, lotId: lot.id, quantity: 30, reason: 'damaged' });
    const card = await svc.card(s.id, ITEM);
    expect(card.rows.map((r) => r.balance)).toEqual([100, 120, 90]);
    expect(card.entries).toBe(120);
    expect(card.exits).toBe(30);
    await expect(svc.receive({ storeId: PHARMACY_STORE_ID, itemId: ITEM, lotNumber: 'X', quantity: 1, expiresAt: null })).rejects.toMatchObject({ message: 'stores.pharmacyOwn' });
    await expect(svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'P', quantity: 1, expiresAt: '2020-01-01' })).rejects.toMatchObject({ message: 'stores.expiredLot' });
  });

  it('transfert magasin → pharmacie : demande par le pharmacien, validation par un autre, réception avec manque justifié', async () => {
    const s = await newStore();
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'T1', quantity: 50, expiresAt: FAR });
    const pharmacyBefore = await qty(PHARMACY_STORE_ID);
    setLocalUser('local-user-pharmacist');
    const t = await svc.requestTransfer({ fromId: s.id, toId: PHARMACY_STORE_ID, note: '', lines: [{ itemId: ITEM, quantity: 40 }] });
    expect(t.status).toBe('pending');
    await expect(svc.approveTransfer(t.id)).rejects.toMatchObject({ kind: 'forbidden' });
    setLocalUser('local-user-admin');
    const sent = await svc.approveTransfer(t.id);
    expect(sent.status).toBe('inTransit');
    expect(await qty(s.id)).toBe(10);
    expect(await qty(PHARMACY_STORE_ID)).toBe(pharmacyBefore);
    setLocalUser('local-user-pharmacist');
    await expect(svc.receiveTransfer(t.id, { [ITEM]: { quantity: 35 } })).rejects.toMatchObject({ message: 'stores.shortReasonRequired' });
    const got = await svc.receiveTransfer(t.id, { [ITEM]: { quantity: 35, reason: 'Boîtes abîmées' } });
    expect(got.status).toBe('received');
    expect(got.lines[0]!.shortReason).toBe('Boîtes abîmées');
    expect(await qty(PHARMACY_STORE_ID)).toBe(pharmacyBefore + 35);
    const card = await svc.card(PHARMACY_STORE_ID, ITEM);
    expect(card.rows.some((r) => r.movement.kind === 'transferIn' && r.movement.ref === t.number)).toBe(true);
  });

  it('transfert pharmacie → magasin : les lots périmés ne partent jamais ; annulation en route = stock rendu', async () => {
    const s = await newStore();
    const before = await qty(PHARMACY_STORE_ID);
    const t = await svc.requestTransfer({ fromId: PHARMACY_STORE_ID, toId: s.id, note: '', lines: [{ itemId: ITEM, quantity: 50 }] });
    const sent = await svc.approveTransfer(t.id);
    const used = sent.lines[0]!.sent!;
    expect(used.reduce((n, x) => n + x.quantity, 0)).toBe(50);
    expect(used.some((x) => x.lotNumber === 'LOT-DEMO-PERIME')).toBe(false);
    expect(await qty(PHARMACY_STORE_ID)).toBe(before - 50);
    await svc.cancelTransfer(t.id, 'Erreur de destination');
    expect(await qty(PHARMACY_STORE_ID)).toBe(before);
    expect(await qty(s.id)).toBe(0);
    const pharmacyLots = await runUnit((u) => u.list(lotsRef));
    expect(pharmacyLots.every((l) => l.quantity >= 0)).toBe(true);
  });

  it('transfert refusé : stock insuffisant, même magasin, ligne en double', async () => {
    const s = await newStore();
    await expect(svc.requestTransfer({ fromId: s.id, toId: s.id, note: '', lines: [{ itemId: ITEM, quantity: 1 }] })).rejects.toMatchObject({ message: 'stores.sameStore' });
    await expect(svc.requestTransfer({ fromId: s.id, toId: PHARMACY_STORE_ID, note: '', lines: [{ itemId: ITEM, quantity: 1 }, { itemId: ITEM, quantity: 2 }] })).rejects.toMatchObject({ message: 'stores.duplicateLine' });
    const t = await svc.requestTransfer({ fromId: s.id, toId: PHARMACY_STORE_ID, note: '', lines: [{ itemId: ITEM, quantity: 1 }] });
    await expect(svc.approveTransfer(t.id)).rejects.toMatchObject({ message: 'stores.insufficientItem' });
    const r = await svc.rejectTransfer(t.id, 'Pas de stock');
    expect(r.status).toBe('rejected');
  });

  it('inventaire : comptage, écarts expliqués, validation → mouvements « inventaire » ; lot trouvé créé', async () => {
    const s = await newStore();
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'I1', quantity: 20, expiresAt: FAR });
    const inv = await svc.openInventory({ storeId: s.id, note: '' });
    await expect(svc.openInventory({ storeId: s.id, note: '' })).rejects.toMatchObject({ message: 'stores.inventoryOpen' });
    await expect(svc.submitInventory(inv.id)).rejects.toMatchObject({ message: 'stores.notAllCounted' });
    const lotId = inv.lines[0]!.lotId;
    await svc.saveCount(inv.id, { counts: { [lotId]: { counted: 17 } }, added: [{ itemId: ITEM, lotNumber: 'TROUVE', expiresAt: FAR, counted: 4, reason: 'Retrouvé en rayon' }] });
    await expect(svc.submitInventory(inv.id)).rejects.toMatchObject({ message: 'stores.differenceReasonRequired' });
    await svc.saveCount(inv.id, { counts: { [lotId]: { counted: 17, reason: 'Casse constatée' } }, added: [{ itemId: ITEM, lotNumber: 'TROUVE', expiresAt: FAR, counted: 4, reason: 'Retrouvé en rayon' }] });
    await svc.submitInventory(inv.id);
    await svc.approveInventory(inv.id);
    expect(await qty(s.id)).toBe(21);
    const card = await svc.card(s.id, ITEM);
    expect(card.rows.filter((r) => r.movement.kind === 'inventory').map((r) => r.movement.delta).sort((a, b) => a - b)).toEqual([-3, 4]);
    const list = await svc.inventories();
    expect(list[0]!.status).toBe('validated');
  });

  it('inventaire de la pharmacie : l\'écart passe dans les mouvements de la pharmacie', async () => {
    const inv = await svc.openInventory({ storeId: PHARMACY_STORE_ID, note: '' });
    const line = inv.lines.find((l) => l.lotNumber === 'LOT-DEMO-A1')!;
    const counts: Record<string, { counted: number | null; reason?: string }> = {};
    for (const l of inv.lines) counts[l.lotId] = l === line ? { counted: line.expected - 2, reason: 'Casse' } : { counted: l.expected };
    await svc.saveCount(inv.id, { counts, added: [] });
    await svc.submitInventory(inv.id);
    await svc.approveInventory(inv.id);
    const lots = await runUnit((u) => u.list(lotsRef));
    expect(lots.find((l) => l.id === line.lotId)!.quantity).toBe(line.expected - 2);
  });

  it('permissions : sans droit, aucune consultation ni mouvement', async () => {
    setLocalUser('local-user-nurse');
    await expect(svc.list()).rejects.toMatchObject({ kind: 'forbidden' });
    setLocalUser('local-user-pharmacist');
    await expect(svc.saveStore({ code: 'Z', name: 'Z', description: '', chiefName: '' })).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(svc.list()).resolves.toBeTruthy();
  });
});
