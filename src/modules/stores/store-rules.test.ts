import { describe, expect, it } from 'vitest';
import { blendCost, isCost, validateSupplier, valueOf } from './store-rules';
import { allocateFefo, difference, inventoryEffects, nextNumber, stockCard, validateApproval, validateInventoryApproval, validateIssue, validateReceipt, validateReception, validateStore, validateSubmit, validateTransferDraft, effectiveRights, formatUnits, toBase, memberMatches, normalizeRights, STORE_RIGHTS, type Inventory, type StoreGrant, type StoreLot, type StoreMember, type StoreMovement, type Transfer } from './store-rules';

const lot = (id: string, quantity: number, expiresAt: string | null, lotNumber = id): StoreLot => ({ id, storeId: 'S1', itemId: 'I1', lotNumber, expiresAt, quantity });
const TODAY = '2026-12-19';

describe('magasins : règles', () => {
  it('magasin : nom et code uniques', () => {
    const list = [{ id: 'a', code: 'MAG1', name: 'Magasin central', kind: 'store' as const, description: '', active: true }];
    expect(validateStore(list, { code: 'x', name: ' ' })).toBe('nameRequired');
    expect(validateStore(list, { code: 'mag1', name: 'Autre' })).toBe('codeTaken');
    expect(validateStore(list, { code: 'M2', name: 'magasin  CENTRAL' })).toBe('nameTaken');
    expect(validateStore(list, { id: 'a', code: 'MAG1', name: 'Magasin central' })).toBeNull();
  });
  it('entrée : quantité, lot et péremption', () => {
    expect(validateReceipt({ quantity: 0, lotNumber: 'A', expiresAt: null }, TODAY)).toBe('quantityInvalid');
    expect(validateReceipt({ quantity: 1.234, lotNumber: 'A', expiresAt: null }, TODAY)).toBe('quantityInvalid');
    expect(validateReceipt({ quantity: 5, lotNumber: ' ', expiresAt: null }, TODAY)).toBe('lotRequired');
    expect(validateReceipt({ quantity: 5, lotNumber: 'A', expiresAt: '2026-01-01' }, TODAY)).toBe('expiredLot');
    expect(validateReceipt({ quantity: 5, lotNumber: 'A', expiresAt: '2027-01-01' }, TODAY)).toBeNull();
  });
  it('sortie : jamais plus que le lot, motif obligatoire', () => {
    expect(validateIssue(undefined, { quantity: 1, reason: 'lost' })).toBe('lotNotFound');
    expect(validateIssue(lot('a', 5, null), { quantity: 6, reason: 'lost' })).toBe('insufficient');
    expect(validateIssue(lot('a', 5, null), { quantity: 2, reason: '' })).toBe('reasonRequired');
    expect(validateIssue(lot('a', 5, null), { quantity: 2, reason: 'other', detail: ' ' })).toBe('reasonRequired');
    expect(validateIssue(lot('a', 5, null), { quantity: 5, reason: 'expired' })).toBeNull();
  });
  it('FEFO : lots les plus proches de la péremption d\'abord, périmés ignorés', () => {
    const lots = [lot('late', 10, '2028-01-01'), lot('soon', 4, '2027-01-01'), lot('old', 50, '2026-01-01'), lot('none', 6, null)];
    expect(allocateFefo(lots, 12, TODAY)).toEqual([{ lotId: 'soon', lotNumber: 'soon', expiresAt: '2027-01-01', quantity: 4 }, { lotId: 'late', lotNumber: 'late', expiresAt: '2028-01-01', quantity: 8 }]);
    expect(allocateFefo(lots, 21, TODAY)).toBeNull();
    expect(allocateFefo(lots, 20, TODAY)!.reduce((s, x) => s + x.quantity, 0)).toBe(20);
  });
  it('transfert : brouillon, validation par un autre, réception sans excédent et manque justifié', () => {
    expect(validateTransferDraft({ fromId: 'a', toId: 'a', lines: [{ itemId: 'i', quantity: 1 }] })).toBe('sameStore');
    expect(validateTransferDraft({ fromId: 'a', toId: 'b', lines: [] })).toBe('noLines');
    expect(validateTransferDraft({ fromId: 'a', toId: 'b', lines: [{ itemId: 'i', quantity: 1 }, { itemId: 'i', quantity: 2 }] })).toBe('duplicateLine');
    expect(validateTransferDraft({ fromId: 'a', toId: 'b', lines: [{ itemId: 'i', quantity: -1 }] })).toBe('quantityInvalid');
    expect(validateTransferDraft({ fromId: 'a', toId: 'b', lines: [{ itemId: 'i', quantity: 3 }] })).toBeNull();
    const t: Transfer = { id: 't', number: 'TR-1', fromId: 'a', toId: 'b', status: 'pending', createdAt: '', createdBy: 'X', createdById: 'u1', note: '', lines: [{ itemId: 'i', label: 'I', requested: 10 }] };
    expect(validateApproval(t, 'u1', false)).toBe('selfValidation');
    expect(validateApproval(t, 'u1', true)).toBeNull();
    expect(validateApproval(t, 'u2', false)).toBeNull();
    expect(validateApproval({ ...t, status: 'received' }, 'u2', false)).toBe('badStatus');
    const moving: Transfer = { ...t, status: 'inTransit', lines: [{ itemId: 'i', label: 'I', requested: 10, sent: [{ lotId: 'l', lotNumber: 'L', expiresAt: null, quantity: 10 }] }] };
    expect(validateReception(moving, { i: { quantity: 11 } })).toBe('overReceived');
    expect(validateReception(moving, { i: { quantity: 8 } })).toBe('shortReasonRequired');
    expect(validateReception(moving, { i: { quantity: 8, reason: 'Casse' } })).toBeNull();
    expect(validateReception(moving, { i: { quantity: 10 } })).toBeNull();
    expect(validateReception(moving, {})).toBe('quantityInvalid');
  });
  it('inventaire : tout compté, écarts expliqués, validation par un autre, effets sans stock négatif', () => {
    const inv: Inventory = { id: 'v', number: 'INV-1', storeId: 'S1', status: 'counting', openedAt: '', openedBy: 'X', openedById: 'u1', note: '', lines: [
      { lotId: 'a', itemId: 'I1', label: 'I', lotNumber: 'A', expiresAt: null, expected: 10, counted: null },
      { lotId: 'new:1', itemId: 'I1', label: 'I', lotNumber: 'N', expiresAt: null, expected: 0, counted: 3, reason: 'Trouvé au comptage' },
    ] };
    expect(validateSubmit(inv)).toBe('notAllCounted');
    const counted: Inventory = { ...inv, lines: [{ ...inv.lines[0]!, counted: 7 }, inv.lines[1]!] };
    expect(validateSubmit(counted)).toBe('differenceReasonRequired');
    const ok: Inventory = { ...counted, lines: [{ ...counted.lines[0]!, reason: 'Casse' }, counted.lines[1]!] };
    expect(validateSubmit(ok)).toBeNull();
    expect(difference(ok.lines[0]!)).toBe(-3);
    const sub: Inventory = { ...ok, status: 'submitted', submitted: { at: '', by: 'X', byId: 'u1' } };
    expect(validateInventoryApproval(sub, 'u1', false)).toBe('selfValidation');
    expect(validateInventoryApproval(sub, 'u2', false)).toBeNull();
    const fx = inventoryEffects(sub, new Map([['a', 10]]));
    expect(fx).toHaveLength(2);
    expect(inventoryEffects(sub, new Map([['a', 2]]))).toBe('negativeResult');
    expect(inventoryEffects(sub, new Map())).toBe('lotNotFound');
  });
  it('fiche de stock : solde après chaque mouvement, entrées et sorties', () => {
    const m = (id: string, at: string, delta: number, itemId = 'I1'): StoreMovement => ({ id, at, by: 'X', storeId: 'S1', itemId, lotId: 'a', lotNumber: 'A', delta, kind: delta > 0 ? 'receive' : 'issue' });
    const card = stockCard([m('3', '2026-12-03', -4), m('1', '2026-12-01', 10), m('2', '2026-12-02', 5), m('4', '2026-12-04', 99, 'I2')], 'I1');
    expect(card.rows.map((r) => r.balance)).toEqual([10, 15, 11]);
    expect(card.rows.map((r) => r.before)).toEqual([0, 10, 15]);
    expect(card).toMatchObject({ entries: 15, exits: 4, balance: 11 });
  });
  it('numérotation', () => {
    expect(nextNumber('TR', [], 2026)).toBe('TR-2026-0001');
    expect(nextNumber('TR', [{ number: 'TR-2026-0007' }, { number: 'TR-2025-0099' }], 2026)).toBe('TR-2026-0008');
  });
});

describe('membres d’un magasin et droits', () => {
  const m = (staffId: string, role: string, rights: StoreGrant[], storeId = 's1'): StoreMember => ({ id: `${storeId}:${staffId}`, storeId, staffId, name: staffId, role, rights });
  const user = { id: 'local-user-pharmacist', role: 'pharmacist' };
  it('normalise les droits : « tout » seul, sans doublon, droit inconnu refusé', () => {
    expect(normalizeRights(['issue', 'receive', 'receive'])).toEqual(['receive', 'issue']);
    expect(normalizeRights(['issue', 'all'])).toEqual(['all']);
    expect(normalizeRights(['issue', 'fly'])).toBeNull();
  });
  it('un membre est reconnu par son identifiant ou par son rôle', () => {
    expect(memberMatches({ staffId: 'local-user-pharmacist', role: 'x' }, user)).toBe(true);
    expect(memberMatches({ staffId: 'DEMO-U-07', role: 'pharmacist' }, user)).toBe(true);
    expect(memberMatches({ staffId: 'DEMO-U-08', role: 'nurse' }, user)).toBe(false);
  });
  it('droits effectifs : propres au magasin, « tout » les donne tous, le gestionnaire a tout partout', () => {
    const members = [m('a', 'pharmacist', ['receive', 'issue']), m('b', 'pharmacist', ['transfer']), m('c', 'pharmacist', ['all'], 's2')];
    expect(effectiveRights(members, 's1', user, false)).toEqual({ member: true, all: false, rights: ['receive', 'issue', 'transfer'] });
    expect(effectiveRights(members, 's2', user, false).all).toBe(true);
    expect(effectiveRights(members, 's3', user, false)).toEqual({ member: false, all: false, rights: [] });
    expect(effectiveRights([], 's3', user, true).rights).toEqual([...STORE_RIGHTS]);
  });
});

describe('unités de mesure', () => {
  const units = [{ label: 'comprimé', factor: 1 }, { label: 'plaquette', factor: 10 }, { label: 'boîte', factor: 100 }];
  it('convertit une quantité saisie en unité de base', () => {
    expect(toBase(2, 100)).toBe(200);
    expect(toBase(1.5, 10)).toBe(15);
    expect(toBase(3, 1)).toBe(3);
  });
  it('décompose le stock dans les unités de l’article', () => {
    expect(formatUnits(1237, units)).toBe('12 boîte + 3 plaquette + 7 comprimé');
    expect(formatUnits(100, units)).toBe('1 boîte');
    expect(formatUnits(5, units)).toBe('5 comprimé');
    expect(formatUnits(0, units)).toBe('0 comprimé');
    expect(formatUnits(8, [{ label: 'pièce', factor: 1 }])).toBe('8 pièce');
  });
});

describe('prix de revient et fournisseurs', () => {
  it('valeur d\'une quantité : arrondie à l\'unité mineure, jamais zéro quand le prix est inconnu', () => {
    expect(valueOf(3, 250)).toBe(750);
    expect(valueOf(3, 0.125)).toBe(0);
    expect(valueOf(100, 0.125)).toBe(13);
    expect(valueOf(5, undefined)).toBeUndefined();
  });
  it('prix moyen pondéré après une entrée', () => {
    expect(blendCost(0, undefined, 10, 5000)).toBe(500);
    expect(blendCost(10, 500, 30, 21000)).toBe(650);
    expect(blendCost(10, undefined, 10, 4000)).toBe(400);
  });
  it('prix saisi : entier positif ou nul (0 = don)', () => {
    expect(isCost(0)).toBe(true);
    expect(isCost(350)).toBe(true);
    expect(isCost(-1)).toBe(false);
    expect(isCost(1.5)).toBe(false);
    expect(isCost(Number.NaN)).toBe(false);
  });
  it('fournisseur : nom obligatoire et unique', () => {
    const list = [{ id: 'a', name: 'Pharmakina', active: true }];
    expect(validateSupplier(list, { name: ' ' })).toBe('supplierNameRequired');
    expect(validateSupplier(list, { name: 'pharmakina' })).toBe('supplierNameTaken');
    expect(validateSupplier(list, { id: 'a', name: 'PHARMAKINA' })).toBeNull();
    expect(validateSupplier(list, { name: 'Autre' })).toBeNull();
  });
});

