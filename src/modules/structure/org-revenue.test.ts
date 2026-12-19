import { describe, expect, it } from 'vitest';
import type { Invoice, InvoiceLine, LedgerEntry } from '@/core/billing/invoice';
import { linkId, unitResolver, diffLinks, unlinkedFamilies, allFamilies, validateGroups, type OrgGroup, type OrgLink } from './org-links';
import type { OrgUnit } from './org-rules';
import { NONE, allocate, revenueByUnit } from './org-revenue';
import { civilDay, presetRange } from './periods';

const unit = (id: string, parentId: string | null): OrgUnit => ({ id, code: id, name: id, parentId, active: true, order: 0 });
const units = [unit('DIR', null), unit('MED', 'DIR'), unit('LAB', 'MED'), unit('ADM', 'DIR')];
const link = (kind: 'family' | 'group' | 'item', key: string, unitId: string | null): OrgLink => ({ id: linkId(kind, key), kind, key, unitId });
const line = (over: Partial<InvoiceLine>): InvoiceLine => ({ id: 'l', itemCode: 'X', label: 'X', category: 'laboratory', quantity: 1, reference: 0, billable: 0, discount: 0, insurerShares: [], subscriptionShare: 0, patientShare: 0, franchise: 0, ticketModerator: 0, basis: 'private', outcome: 'covered', needsAuthorization: false, justification: [], rules: {} as InvoiceLine['rules'], ...over } as InvoiceLine);
const invoice = (id: string, lines: InvoiceLine[], over: Partial<Invoice> = {}): Invoice => ({ id, number: id, patientId: 'p', patientName: 'P', currency: 'USD', status: 'awaitingPayment', createdAt: '2026-12-10T10:00:00', createdBy: 'x', lines, totals: { reference: 0, billable: 0, discount: 0, insurer: 0, subscription: 0, patient: 0 }, sourceKeys: [], ...over } as Invoice);
const pay = (id: string, invoiceId: string, amount: number, over: Partial<LedgerEntry> = {}): LedgerEntry => ({ id, at: '2026-12-11T10:00:00', invoiceId, patientId: 'p', kind: 'payment', currency: 'USD', amount, cashier: 'c', ...over });
const base = { units, from: '2026-12-01', to: '2026-12-31', dayOf: (iso: string) => civilDay(new Date(iso)) };

describe('liens', () => {
  it("l'exception par prestation l'emporte sur la famille ; aucun lien = non réparti", () => {
    const r = unitResolver([link('family', 'laboratory', 'LAB'), link('item', 'LAB-GLY', 'ADM'), link('family', 'pharmacy', null)]);
    expect(r({ itemCode: 'LAB-GLY', category: 'laboratory' })).toBe('ADM');
    expect(r({ itemCode: 'LAB-X', category: 'laboratory' })).toBe('LAB');
    expect(r({ itemCode: 'P1', category: 'pharmacy' })).toBeUndefined();
  });
  it('différences : ajout, changement et retrait', () => {
    const saved = [link('family', 'laboratory', 'LAB'), link('item', 'A', 'ADM')];
    const out = diffLinks(saved, [{ kind: 'family', key: 'laboratory', unitId: 'MED' }, { kind: 'family', key: 'pharmacy', unitId: 'ADM' }]);
    expect(out).toEqual([{ kind: 'family', key: 'laboratory', unitId: 'MED' }, { kind: 'family', key: 'pharmacy', unitId: 'ADM' }, { kind: 'item', key: 'A', unitId: null }]);
    expect(diffLinks(saved, [{ kind: 'family', key: 'laboratory', unitId: 'LAB' }, { kind: 'item', key: 'A', unitId: 'ADM' }])).toEqual([]);
    expect(unlinkedFamilies(saved, ['laboratory', 'pharmacy'])).toEqual(['pharmacy']);
  });
});

describe('groupes de prestations', () => {
  const group = (id: string, name: string, itemCodes: string[], active = true): OrgGroup => ({ id, name, itemCodes, active });
  it('priorité : exception > groupe > famille ; groupe désactivé ignoré', () => {
    const links = [link('family', 'procedure', 'MED'), link('group', 'G1', 'LAB'), link('item', 'KIN-2', 'ADM')];
    const r = unitResolver(links, [group('G1', 'Kinésithérapie', ['KIN-1', 'KIN-2'])]);
    expect(r({ itemCode: 'KIN-1', category: 'procedure' })).toBe('LAB');
    expect(r({ itemCode: 'KIN-2', category: 'procedure' })).toBe('ADM');
    expect(r({ itemCode: 'ACT-9', category: 'procedure' })).toBe('MED');
    const off = unitResolver(links, [group('G1', 'Kinésithérapie', ['KIN-1'], false)]);
    expect(off({ itemCode: 'KIN-1', category: 'procedure' })).toBe('MED');
  });
  it('contrôle des groupes', () => {
    expect(validateGroups([group('a', 'Kiné', ['X']), group('b', 'Appareillage', ['Y'])])).toBeNull();
    expect(validateGroups([group('a', '  ', [])])).toBe('groupName');
    expect(validateGroups([group('a', 'Kiné', []), group('b', ' kine ', [])])).toBe('groupNameTaken');
    expect(validateGroups([group('a', 'Kiné', ['X']), group('b', 'Autre', ['X'])])).toBe('groupItemTwice');
    expect(validateGroups([group('a', 'Kiné', ['X']), group('b', 'Autre', ['X'], false)])).toBeNull();
  });
  it('familles : base puis catégories inconnues du catalogue', () => {
    expect(allFamilies(['a', 'b'], ['b', 'z', 'c', 'z', ''])).toEqual(['a', 'b', 'c', 'z']);
  });
  it('les recettes suivent le groupe', () => {
    const inv = invoice('IG', [line({ id: 'a', itemCode: 'KIN-1', category: 'procedure', billable: 600 })]);
    const [r] = revenueByUnit({ ...base, invoices: [inv], ledger: [], links: [link('group', 'G1', 'LAB')], groups: [group('G1', 'Kiné', ['KIN-1'])] }).currencies;
    expect(r!.own.LAB!.invoiced).toBe(600);
  });
});

describe('allocate', () => {
  it('répartit au plus fort reste, somme exacte, signe conservé', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocate(5, [0, 0])).toEqual([5, 0]);
    for (const [a, w] of [[1001, [3, 7, 11]], [7, [1, 1]], [999, [0, 5, 0, 5]]] as const) expect(allocate(a, w).reduce((s, x) => s + x, 0)).toBe(a);
  });
});

describe('revenueByUnit', () => {
  const links = [link('family', 'laboratory', 'LAB'), link('family', 'consultation', 'MED')];
  const inv = invoice('I1', [line({ id: 'a', itemCode: 'L1', category: 'laboratory', billable: 1000, patientShare: 1000 }), line({ id: 'b', itemCode: 'C1', category: 'consultation', billable: 3000, patientShare: 3000 }), line({ id: 'c', itemCode: 'Z', category: 'pharmacy', billable: 500, patientShare: 500 })]);
  it('facturé par unité, cumul vers le haut et « non réparti »', () => {
    const [r] = revenueByUnit({ ...base, invoices: [inv], ledger: [], links }).currencies;
    expect(r!.own.LAB!.invoiced).toBe(1000);
    expect(r!.total.MED!.invoiced).toBe(4000);
    expect(r!.total.DIR!.invoiced).toBe(4000);
    expect(r!.none.invoiced).toBe(500);
    expect(r!.grand.invoiced).toBe(4500);
    expect(r!.basis).toEqual({ snapshot: 0, live: 2, none: 1 });
  });
  it("l'unité enregistrée sur la ligne l'emporte sur le rattachement actuel", () => {
    const snap = invoice('I2', [line({ id: 'a', itemCode: 'L1', category: 'laboratory', billable: 800, patientShare: 800, unitId: 'ADM' })]);
    const [r] = revenueByUnit({ ...base, invoices: [snap], ledger: [], links }).currencies;
    expect(r!.own.ADM!.invoiced).toBe(800);
    expect(r!.own.LAB).toBeUndefined();
    expect(r!.basis.snapshot).toBe(1);
  });
  it('encaissé : prorata de la part patient, paiements − remboursements, somme exacte', () => {
    const ledger = [pay('p1', 'I1', 1000), pay('p2', 'I1', 1001, { at: '2026-12-12T09:00:00' }), pay('r1', 'I1', 101, { kind: 'refund', at: '2026-12-13T09:00:00' })];
    const [r] = revenueByUnit({ ...base, invoices: [inv], ledger, links }).currencies;
    expect(r!.grand.collected).toBe(1000 + 1001 - 101);
    expect(r!.total.DIR!.collected + r!.none.collected).toBe(1900);
  });
  it('règlement d\'organisme réparti selon la part de cet organisme', () => {
    const shared = invoice('I3', [line({ id: 'a', itemCode: 'L1', category: 'laboratory', billable: 1000, insurerShares: [{ coverageId: 'c', organizationId: 'O1', contractId: 'k', role: 'primary', rateBp: 8000, amount: 800 }] as never }), line({ id: 'b', itemCode: 'C1', category: 'consultation', billable: 1000, insurerShares: [{ coverageId: 'c', organizationId: 'O2', contractId: 'k', role: 'primary', rateBp: 8000, amount: 800 }] as never })]);
    const [r] = revenueByUnit({ ...base, invoices: [shared], ledger: [pay('s1', 'I3', 800, { kind: 'insurerSettlement', organizationId: 'O1' })], links }).currencies;
    expect(r!.own.LAB!.collected).toBe(800);
    expect(r!.own.MED!.collected).toBe(0);
  });
  it('ignore les factures annulées et les mouvements hors période', () => {
    const cancelled = invoice('I4', [line({ billable: 999, category: 'laboratory' })], { status: 'cancelled' });
    const old = invoice('I5', [line({ billable: 777, category: 'laboratory' })], { createdAt: '2026-11-02T10:00:00' });
    const result = revenueByUnit({ ...base, invoices: [cancelled, old], ledger: [pay('x', 'I5', 777, { at: '2026-11-03T10:00:00' })], links });
    expect(result.currencies).toEqual([]);
  });
  it('une unité inconnue (supprimée côté entreprise) retombe dans « non réparti »', () => {
    const ghost = invoice('I6', [line({ billable: 100, category: 'laboratory', unitId: 'GONE' })]);
    const [r] = revenueByUnit({ ...base, invoices: [ghost], ledger: [], links: [] }).currencies;
    expect(r!.own[NONE]!.invoiced).toBe(100);
  });
});

describe('periods', () => {
  it('prédéfinies', () => {
    const now = new Date(2026, 11, 19);
    expect(presetRange('today', now)).toEqual({ from: '2026-12-19', to: '2026-12-19' });
    expect(presetRange('thisMonth', now)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('lastMonth', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('thisYear', new Date(2027, 0, 5))).toEqual({ from: '2027-01-01', to: '2027-12-31' });
    expect(presetRange('lastMonth', new Date(2027, 0, 5))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});
