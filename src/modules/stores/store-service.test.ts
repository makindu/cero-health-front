import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});

// L'annuaire du personnel a son propre stockage navigateur : en test, on le remplace par les comptes de démonstration.
vi.mock('../administration/data', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { DEMO_USERS: unknown[] }>();
  return { ...original, staffRepo: { list: async () => original.DEMO_USERS } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { catalogRef } from '../finance/collections';
import { lotsRef } from '../pharmacy/collections';
import { PHARMACY_STORE_ID, stores as svc } from './store-service';

const ITEM = 'cat-06';
const FAR = '2035-12-31';

async function newStore(code = 'MAG1', name = 'Magasin central') {
  return svc.saveStore({ code, name, description: '' });
}
async function assign(storeId: string, role: string, rights: string[]) {
  const who = (await svc.staff()).find((x) => x.role === role)!;
  return svc.saveMember({ storeId, staffId: who.id, rights });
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
    await expect(svc.saveStore({ id: PHARMACY_STORE_ID, code: 'X', name: 'Autre', description: '' })).rejects.toMatchObject({ message: 'stores.systemLocked' });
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
    await assign(s.id, 'pharmacist', ['transfer']);
    await assign(PHARMACY_STORE_ID, 'pharmacist', ['receiveTransfer']);
    setLocalUser('local-user-pharmacist');
    const t = await svc.requestTransfer({ fromId: s.id, toId: PHARMACY_STORE_ID, note: '', lines: [{ itemId: ITEM, quantity: 40 }] });
    expect(t.status).toBe('pending');
    await expect(svc.approveTransfer(t.id)).rejects.toMatchObject({ message: 'stores.noStoreRight' });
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
    await expect(svc.saveStore({ code: 'Z', name: 'Z', description: '' })).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(svc.list()).resolves.toBeTruthy();
  });

  it('droits par magasin : sans affectation rien ne se voit ni ne se fait ; chaque droit ouvre uniquement son action', async () => {
    const s = await newStore();
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'D1', quantity: 10, expiresAt: FAR });
    setLocalUser('local-user-pharmacist');
    const seen = (await svc.list()).find((o) => o.store.id === s.id)!;
    expect(seen.member).toBe(false);
    expect(seen.rights).toEqual([]);
    await expect(svc.stock(s.id)).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    await expect(svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'X', quantity: 1, expiresAt: FAR })).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    await expect(svc.saveMember({ storeId: s.id, staffId: 'x', rights: ['all'] })).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    setLocalUser('local-user-admin');
    await assign(s.id, 'pharmacist', ['receive']);
    setLocalUser('local-user-pharmacist');
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'D2', quantity: 5, expiresAt: FAR });
    expect((await svc.stock(s.id)).rows.length).toBe(1);
    const lot = (await svc.stock(s.id)).rows[0]!.lots[0]!;
    await expect(svc.issue({ storeId: s.id, lotId: lot.id, quantity: 1, reason: 'lost' })).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    await expect(svc.openInventory({ storeId: s.id, note: '' })).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    setLocalUser('local-user-admin');
    await assign(s.id, 'pharmacist', ['issue', 'count']);
    setLocalUser('local-user-pharmacist');
    await expect(svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'D3', quantity: 1, expiresAt: FAR })).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    await svc.issue({ storeId: s.id, lotId: lot.id, quantity: 1, reason: 'damaged' });
    const inv = await svc.openInventory({ storeId: s.id, note: '' });
    await expect(svc.approveInventory(inv.id)).rejects.toMatchObject({ message: 'stores.noStoreRight' });
    setLocalUser('local-user-admin');
    const who = (await svc.staff()).find((x) => x.role === 'pharmacist')!;
    await svc.removeMember(`${s.id}:${who.id}`);
    setLocalUser('local-user-pharmacist');
    await expect(svc.stock(s.id)).rejects.toMatchObject({ message: 'stores.noStoreRight' });
  });

  it('entrée groupée : plusieurs articles sous un seul lot, tout ou rien', async () => {
    const s = await newStore();
    const ITEM2 = (await svc.items()).find((i) => i.id !== ITEM && i.category !== 'pharmacy')?.id ?? (await svc.items()).find((i) => i.id !== ITEM)!.id;
    await svc.receiveMany({ storeId: s.id, lotNumber: 'BL-001', reference: 'BL 12', lines: [{ itemId: ITEM, quantity: 10, expiresAt: FAR }, { itemId: ITEM2, quantity: 4, expiresAt: null, note: 'Boîte écrasée' }] });
    const rows = (await svc.stock(s.id)).rows;
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.lots.every((l) => l.lotNumber === 'BL-001'))).toBe(true);
    expect((await svc.movements(s.id)).some((m) => (m.reason ?? '').includes('Boîte écrasée'))).toBe(true);
    await expect(svc.receiveMany({ storeId: s.id, lotNumber: 'BL-002', lines: [{ itemId: ITEM, quantity: 5, expiresAt: FAR }, { itemId: ITEM2, quantity: 0, expiresAt: null }] })).rejects.toMatchObject({ message: 'stores.quantityInvalid' });
    expect(await qty(s.id)).toBe(10);
    await expect(svc.receiveMany({ storeId: s.id, lotNumber: 'BL-003', lines: [{ itemId: ITEM, quantity: 1, expiresAt: FAR }, { itemId: ITEM, quantity: 1, expiresAt: FAR }] })).rejects.toMatchObject({ message: 'stores.duplicateLine' });
    await expect(svc.receiveMany({ storeId: s.id, lotNumber: 'BL-004', lines: [] })).rejects.toMatchObject({ message: 'stores.noLines' });
  });

  it('responsable : choisi dans le personnel, membre d\'office avec tous les droits, droits non modifiables', async () => {
    const chief = (await svc.staff()).find((x) => x.role === 'pharmacist')!;
    const s = await svc.saveStore({ code: 'RESP', name: 'Magasin du responsable', description: '', chiefId: chief.id });
    expect(s.chiefName).toBe(chief.name);
    const m = (await svc.members()).find((x) => x.storeId === s.id)!;
    expect(m.rights).toEqual(['all']);
    expect(m.chief).toBe(true);
    await expect(svc.saveMember({ storeId: s.id, staffId: chief.id, rights: ['receive'] })).rejects.toMatchObject({ message: 'stores.chiefLocked' });
    await expect(svc.removeMember(m.id)).rejects.toMatchObject({ message: 'stores.chiefLocked' });
    await expect(svc.saveStore({ code: 'R2', name: 'R2', description: '', chiefId: 'inconnu' })).rejects.toMatchObject({ message: 'stores.staffUnknown' });
    // « tout » dans le magasin permet de gérer ses membres
    setLocalUser('local-user-pharmacist');
    const other = (await svc.staff()).find((x) => x.role === 'nurse')!;
    await expect(svc.saveMember({ storeId: s.id, staffId: other.id, rights: [] })).rejects.toMatchObject({ message: 'stores.rightsRequired' });
    await expect(svc.saveMember({ storeId: s.id, staffId: other.id, rights: ['fly'] })).rejects.toMatchObject({ message: 'stores.unknownRight' });
    await svc.saveMember({ storeId: s.id, staffId: other.id, rights: ['receive'] });
  });

  it('unités de mesure : saisie en boîte, stock en unité de base, unité étrangère refusée', async () => {
    await runUnit(async (u) => {
      await u.insert(catalogRef, { id: 'cat-pack', code: 'PACK', label: 'Gants', category: 'consumable', price: { minor: 100, currency: 'USD' }, active: true, stock: { itemId: 'cat-pack', perUnit: 100 }, unit: 'boîte', baseUnit: 'gant' }, { action: 'test' });
      await u.insert(catalogRef, { id: 'cat-pack-sachet', code: 'PACK-S', label: 'Gants — sachet', category: 'consumable', price: { minor: 10, currency: 'USD' }, active: true, stock: { itemId: 'cat-pack', perUnit: 10 }, unit: 'sachet' }, { action: 'test' });
    });
    const item = (await svc.items()).find((i) => i.id === 'cat-pack')!;
    expect(item.units.map((x) => [x.label, x.factor])).toEqual([['gant', 1], ['sachet', 10], ['boîte', 100]]);
    const s = await newStore();
    await svc.receiveMany({ storeId: s.id, lotNumber: 'U1', lines: [{ itemId: 'cat-pack', quantity: 2, factor: 100, expiresAt: null }, { itemId: ITEM, quantity: 3, expiresAt: FAR }] });
    expect((await svc.stock(s.id)).rows.find((r) => r.itemId === 'cat-pack')!.total).toBe(200);
    await expect(svc.receiveMany({ storeId: s.id, lotNumber: 'U2', lines: [{ itemId: 'cat-pack', quantity: 1, factor: 7, expiresAt: null }] })).rejects.toMatchObject({ message: 'stores.unitUnknown' });
    const lot = (await svc.stock(s.id)).rows.find((r) => r.itemId === 'cat-pack')!.lots[0]!;
    await svc.issue({ storeId: s.id, lotId: lot.id, quantity: 3, factor: 10, reason: 'damaged' });
    expect((await svc.stock(s.id)).rows.find((r) => r.itemId === 'cat-pack')!.total).toBe(170);
    await expect(svc.issue({ storeId: s.id, lotId: lot.id, quantity: 2, factor: 100, reason: 'damaged' })).rejects.toMatchObject({ message: 'stores.insufficient' });
  });

  it('tableau de bord : lots à surveiller et tâches, seulement dans les magasins que l\'utilisateur voit', async () => {
    const s = await newStore();
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'W1', quantity: 5, expiresAt: soon });
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'W2', quantity: 5, expiresAt: FAR });
    const admin = await svc.watch();
    expect(admin.expiry.lots.some((l) => l.storeId === s.id && l.lotNumber === 'W1' && l.state === 'soon')).toBe(true);
    expect(admin.expiry.lots.some((l) => l.lotNumber === 'W2')).toBe(false);
    expect(admin.expiry.expired).toBeGreaterThan(0); // le lot périmé de la pharmacie de démonstration
    setLocalUser('local-user-pharmacist');
    expect((await svc.watch()).expiry.lots.some((l) => l.storeId === s.id)).toBe(false); // non affecté : ce magasin reste invisible
    setLocalUser('local-user-admin');
    await assign(s.id, 'pharmacist', ['receive']);
    setLocalUser('local-user-pharmacist');
    expect((await svc.watch()).expiry.lots.some((l) => l.storeId === s.id && l.lotNumber === 'W1')).toBe(true);
    setLocalUser('local-user-nurse');
    // L'infirmier n'a pas accès aux magasins : aucune tâche et aucun lot des magasins ; il ne voit que les lots de la pharmacie, comme son droit Pharmacie.
    const nurse = await svc.watch();
    expect(nurse.todo).toEqual({ toApprove: 0, toReceive: 0, toValidateCount: 0 });
    expect(nurse.expiry.lots.every((l) => l.storeId === PHARMACY_STORE_ID)).toBe(true);
  });

  it('FEFO à la sortie manuelle : retirer un lot qui périme plus tard que le voisin exige une confirmation, tracée', async () => {
    const s = await newStore();
    const early = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'TOT', quantity: 10, expiresAt: early });
    await svc.receive({ storeId: s.id, itemId: ITEM, lotNumber: 'TARD', quantity: 10, expiresAt: FAR });
    const lots = (await svc.stock(s.id)).rows[0]!.lots;
    const tot = lots.find((l) => l.lotNumber === 'TOT')!;
    const tard = lots.find((l) => l.lotNumber === 'TARD')!;
    await expect(svc.issue({ storeId: s.id, lotId: tard.id, quantity: 2, reason: 'damaged' })).rejects.toMatchObject({ message: 'stores.fefoConfirm' });
    expect(await qty(s.id)).toBe(20);
    await svc.issue({ storeId: s.id, lotId: tot.id, quantity: 2, reason: 'damaged' }); // le plus proche de la péremption : aucune confirmation
    await svc.issue({ storeId: s.id, lotId: tard.id, quantity: 2, reason: 'damaged', confirmEarlier: true });
    expect(await qty(s.id)).toBe(16);
    expect((await svc.movements(s.id)).some((m) => (m.reason ?? '').includes('FEFO ignoré') && (m.reason ?? '').includes('TOT'))).toBe(true);
  });

  it('prix de revient : valeur à l\'entrée, prix moyen pondéré, sortie valorisée, fournisseur tracé', async () => {
    const s = await newStore();
    const sup = await svc.saveSupplier({ name: 'Pharmakina', phone: '0990000000' });
    await expect(svc.saveSupplier({ name: 'pharmakina' })).rejects.toMatchObject({ message: 'stores.supplierNameTaken' });
    await expect(svc.receiveMany({ storeId: s.id, lotNumber: 'C1', lines: [{ itemId: ITEM, quantity: 2, expiresAt: FAR, unitCost: -1 }] })).rejects.toMatchObject({ message: 'stores.costInvalid' });
    await expect(svc.receiveMany({ storeId: s.id, lotNumber: 'C1', supplierId: 'inconnu', lines: [{ itemId: ITEM, quantity: 2, expiresAt: FAR, unitCost: 500 }] })).rejects.toMatchObject({ message: 'stores.supplierUnknown' });
    await svc.receiveMany({ storeId: s.id, lotNumber: 'C1', reference: 'BL-1', supplierId: sup.id, lines: [{ itemId: ITEM, quantity: 2, expiresAt: FAR, unitCost: 500 }] });
    expect((await svc.stock(s.id)).rows[0]!.value).toBe(1000);
    const lot = (await svc.stock(s.id)).rows[0]!.lots[0]!;
    await svc.issue({ storeId: s.id, lotId: lot.id, quantity: 1, reason: 'damaged' });
    expect((await svc.stock(s.id)).rows[0]!.value).toBe(500);
    // deuxième entrée du même lot à un autre prix : 1 × 500 + 3 × 700 = 2 600 pour 4 unités = 650
    await svc.receiveMany({ storeId: s.id, lotNumber: 'C1', supplierId: sup.id, lines: [{ itemId: ITEM, quantity: 3, expiresAt: FAR, unitCost: 700 }] });
    const row = (await svc.stock(s.id)).rows[0]!;
    expect(row.total).toBe(4);
    expect(row.value).toBe(2600);
    expect(row.lots[0]!.unitCost).toBe(650);
    const moves = await svc.movements(s.id);
    expect(moves.filter((m) => m.kind === 'receive').every((m) => m.supplierName === 'Pharmakina')).toBe(true);
    expect(moves.find((m) => m.kind === 'issue')!.value).toBe(-500);
    // une entrée sans prix reste « valeur inconnue » : jamais un faux zéro
    const bare = await newStore('MAG9', 'Sans prix');
    await svc.receive({ storeId: bare.id, itemId: ITEM, lotNumber: 'N1', quantity: 5, expiresAt: FAR });
    expect((await svc.stock(bare.id)).rows[0]!.value).toBeUndefined();
  });

  it('le prix de revient suit la marchandise d\'un magasin à l\'autre', async () => {
    const a = await newStore('A', 'Magasin A');
    const b = await newStore('B', 'Magasin B');
    await svc.receiveMany({ storeId: a.id, lotNumber: 'T1', lines: [{ itemId: ITEM, quantity: 10, expiresAt: FAR, unitCost: 400 }] });
    const t = await svc.requestTransfer({ fromId: a.id, toId: b.id, note: '', lines: [{ itemId: ITEM, quantity: 4 }] });
    await svc.approveTransfer(t.id);
    await svc.receiveTransfer(t.id, { [ITEM]: { quantity: 4 } });
    expect((await svc.stock(a.id)).rows[0]!.value).toBe(2400);
    expect((await svc.stock(b.id)).rows[0]!.value).toBe(1600);
  });

  it('magasin rattaché à un service : le service doit exister dans la structure', async () => {
    await expect(svc.saveStore({ code: 'S1', name: 'Magasin kiné', description: '', unitId: 'service-inconnu' })).rejects.toMatchObject({ message: 'stores.orgUnitUnknown' });
  });

  it('seuils et emplacement : propres à chaque magasin, validés, visibles sur le stock et la fiche', async () => {
    const a = await newStore('A', 'Magasin A');
    const b = await newStore('B', 'Magasin B');
    for (const m of [a, b]) await svc.receiveMany({ storeId: m.id, lotNumber: 'S1', lines: [{ itemId: ITEM, quantity: 10, expiresAt: FAR, unitCost: 100 }] });
    await expect(svc.saveSetting({ storeId: a.id, itemId: ITEM, alarm: -1 })).rejects.toMatchObject({ message: 'stores.alarmInvalid' });
    await expect(svc.saveSetting({ storeId: a.id, itemId: ITEM, alarm: 20, max: 10 })).rejects.toMatchObject({ message: 'stores.maxBelowAlarm' });
    await expect(svc.saveSetting({ storeId: a.id, itemId: 'inconnu', alarm: 1 })).rejects.toMatchObject({ message: 'stores.itemUnknown' });
    await svc.saveSetting({ storeId: a.id, itemId: ITEM, alarm: 5, max: 200, location: '  Rayon 3  ' });
    const row = (await svc.stock(a.id)).rows[0]!;
    expect([row.alarm, row.max, row.location]).toEqual([5, 200, 'Rayon 3']);
    expect((await svc.stock(b.id)).rows[0]!.alarm).toBeUndefined();
    await svc.saveSetting({ storeId: a.id, itemId: ITEM });
    expect((await svc.stock(a.id)).rows[0]!.alarm).toBeUndefined();
    const card = await svc.card(a.id, ITEM);
    expect(Object.values(card.expiries)).toEqual([FAR]);
  });

  it('consommation interne : motif, bénéficiaire, valorisation ; la sortie manuelle « consommation » est refusée', async () => {
    const s = await newStore('C1', 'Dépôt kiné');
    await svc.receiveMany({ storeId: s.id, lotNumber: 'K1', lines: [{ itemId: ITEM, quantity: 100, expiresAt: FAR, unitCost: 50 }] });
    const lot = (await svc.stock(s.id)).rows[0]!.lots[0]!;
    await expect(svc.issue({ storeId: s.id, lotId: lot.id, quantity: 1, reason: 'consumption' })).rejects.toMatchObject({ message: 'stores.motifRequired' });
    await expect(svc.consume({ storeId: s.id, lotId: lot.id, quantity: 2, motifId: 'motif-care' })).rejects.toMatchObject({ message: 'stores.beneficiaryRequired' });
    await expect(svc.consume({ storeId: s.id, lotId: lot.id, quantity: 2, motifId: 'inconnu' })).rejects.toMatchObject({ message: 'stores.motifUnknown' });
    expect(await qty(s.id)).toBe(100);
    const c = await svc.consume({ storeId: s.id, lotId: lot.id, quantity: 4, motifId: 'motif-care', patientId: 'p1', patientName: 'Jean Test' });
    expect(c).toMatchObject({ quantity: 4, value: 200, kind: 'patient', patientName: 'Jean Test', motifName: 'Soin sans prescription' });
    expect(await qty(s.id)).toBe(96);
    await svc.consume({ storeId: s.id, lotId: lot.id, quantity: 1, motifId: 'motif-service', unitId: 'u1' });
    await svc.consume({ storeId: s.id, lotId: lot.id, quantity: 1, motifId: 'motif-other' });
    const list = await svc.consumptions({ from: '2000-01-01', to: '2100-01-01' });
    expect(list).toHaveLength(3);
    expect(list.find((x) => x.kind === 'service')!.unitId).toBe('u1');
    expect(await svc.consumptions({ from: '2000-01-01', to: '2000-12-31' })).toHaveLength(0);
    const moves = (await svc.movements(s.id)).filter((m) => m.kind === 'issue');
    expect(moves.find((m) => m.value === -200)!.reason).toContain('Soin sans prescription : Jean Test');
  });

  it('plafond par agent : dépassement refusé sans rien enregistrer ; prix inconnu = plafond invérifiable', async () => {
    const s = await newStore('C2', 'Dépôt personnel');
    await svc.receiveMany({ storeId: s.id, lotNumber: 'P1', lines: [{ itemId: ITEM, quantity: 100, expiresAt: FAR, unitCost: 50 }] });
    const lot = (await svc.stock(s.id)).rows[0]!.lots[0]!;
    const staffId = (await svc.staff())[0]!.id;
    await expect(svc.saveMotif({ name: 'Cadeau', kind: 'staff', ceilingAmount: -5 })).rejects.toMatchObject({ message: 'stores.ceilingInvalid' });
    const motif = await svc.saveMotif({ name: 'Cadeau', kind: 'staff', ceilingAmount: 500, ceilingPeriod: 'month' });
    await expect(svc.saveMotif({ name: ' cadeau ', kind: 'other' })).rejects.toMatchObject({ message: 'stores.motifNameTaken' });
    await svc.consume({ storeId: s.id, lotId: lot.id, quantity: 8, motifId: motif.id, staffId });
    await expect(svc.consume({ storeId: s.id, lotId: lot.id, quantity: 3, motifId: motif.id, staffId })).rejects.toMatchObject({ message: 'stores.ceilingExceeded' });
    expect(await qty(s.id)).toBe(92);
    await svc.consume({ storeId: s.id, lotId: lot.id, quantity: 2, motifId: motif.id, staffId });
    expect(await qty(s.id)).toBe(90);
    await svc.setMotifActive(motif.id, false);
    await expect(svc.consume({ storeId: s.id, lotId: lot.id, quantity: 1, motifId: motif.id, staffId })).rejects.toMatchObject({ message: 'stores.motifInactive' });
    const bare = await newStore('C3', 'Sans prix');
    await svc.receive({ storeId: bare.id, itemId: ITEM, lotNumber: 'N1', quantity: 5, expiresAt: FAR });
    const bareLot = (await svc.stock(bare.id)).rows[0]!.lots[0]!;
    const m2 = await svc.saveMotif({ name: 'Don personnel', kind: 'staff', ceilingAmount: 100, ceilingPeriod: 'week' });
    await expect(svc.consume({ storeId: bare.id, lotId: bareLot.id, quantity: 1, motifId: m2.id, staffId })).rejects.toMatchObject({ message: 'stores.ceilingNeedsCost' });
    expect(await qty(bare.id)).toBe(5);
  });
});
