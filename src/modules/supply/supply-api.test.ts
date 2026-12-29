import { describe, expect, it } from 'vitest';
import { canCancel } from './supply-rules';
import { checkBody, createBody, deliverableStores, receiveBody, requestFrom, unitChoices } from './supply-api';

describe('supply-api', () => {
  it('lit une demande reçue avec ses étapes et sa dépense', () => {
    const r = requestFrom({
      id: 3, number: 'DA-2026-000003', status: 'received', department_id: 12, unit_name: 'Pédiatrie', deposit_id: 2, deposit_name: 'Magasin central', subject: 'Gants', needed_by: null,
      created_by: 7, authorized_minor: 5000,
      lines: [{ catalog_item_id: 9, label: 'Gants', unit: 'paire', requested: 100, granted: 80, unit_price_minor: 50, received: 80, unit_cost_minor: 45 }],
      steps: [{ stage: 'submitted', by: 7, by_name: 'Alice', at: '2026-12-20T08:00:00+00:00', note: null }, { stage: 'checked', by: 8, by_name: 'Bob', at: '2026-12-21T08:00:00+00:00', note: 'ok' }, { stage: 'approved', by: 9, by_name: 'Chef', at: '2026-12-22T08:00:00+00:00', note: null }],
      received: { at: '2026-12-23T08:00:00+00:00', by: 10, lot_number: 'L1', reference: null, supplier_name: 'Pharmakina', amount_minor: 3600, expense_id: 44 },
    });
    expect(r).toMatchObject({ id: '3', unitId: '12', toStoreId: '2', created: { by: 'Alice', byId: '7' }, checked: { by: 'Bob', note: 'ok' }, approved: { authorized: 5000 }, received: { lotNumber: 'L1', amount: 3600, expenseId: '44', supplierName: 'Pharmakina' } });
    expect(r.lines[0]).toEqual({ itemId: '9', label: 'Gants', unit: 'paire', requested: 100, granted: 80, estimate: 50, received: 80, unitCost: 45 });
    expect(r.closed).toBeUndefined();
  });
  it('lit le service demandeur : l\'unité de structure d\'abord, sinon le département', () => {
    expect(requestFrom({ id: 1, status: 'submitted', org_unit_id: 77, department_id: 0, unit_name: 'Maternité', lines: [], steps: [] }).unitId).toBe('77');
    expect(requestFrom({ id: 2, status: 'submitted', org_unit_id: null, department_id: 12, lines: [], steps: [] }).unitId).toBe('12');
    expect(requestFrom({ id: 3, status: 'submitted', org_unit_id: null, department_id: 0, lines: [], steps: [] }).unitId).toBe('');
  });
  it('lit la validation du service et le droit de valider donné par le serveur', () => {
    const waiting = requestFrom({ id: 5, status: 'submitted', org_unit_id: 77, unit_name: 'Pédiatrie', can_validate: true, lines: [], steps: [{ stage: 'submitted', by: 7, by_name: 'Alice', at: '2026-12-28T08:00:00+00:00', note: null }] });
    expect(waiting.status).toBe('submitted');
    expect(waiting.canValidate).toBe(true);
    expect(waiting.validated).toBeUndefined();
    const done = requestFrom({
      id: 6, status: 'validated', org_unit_id: 77, can_validate: false, lines: [],
      steps: [{ stage: 'submitted', by: 7, by_name: 'Alice', at: '2026-12-28T08:00:00+00:00', note: null }, { stage: 'validated', by: 9, by_name: 'Chef', at: '2026-12-28T09:00:00+00:00', note: 'Besoin réel' }],
    });
    expect(done.status).toBe('validated');
    expect(done.validated).toMatchObject({ by: 'Chef', byId: '9', note: 'Besoin réel' });
    expect(done).not.toHaveProperty('canValidate');
  });
  it('liste les unités actives avec leur chemin, triées par nom', () => {
    const out = unitChoices([
      { id: '1', name: 'Hôpital', parentId: null, active: true }, { id: '2', name: 'Pédiatrie', parentId: '1', active: true },
      { id: '3', name: 'Pédiatrie', parentId: '4', active: true }, { id: '4', name: 'Clinique', parentId: '1', active: true }, { id: '5', name: 'Ancien', parentId: '1', active: false },
    ]);
    expect(out.map((u) => u.id)).toEqual(['4', '1', '2', '3']);
    expect(out.find((u) => u.id === '3')?.path).toBe('Hôpital › Clinique');
    expect(out.find((u) => u.id === '1')).not.toHaveProperty('path');
  });
  it('lit un refus avec son motif', () => {
    const r = requestFrom({ id: 1, status: 'rejected', lines: [], steps: [{ stage: 'submitted', by: 1, by_name: 'A', at: 'x' }, { stage: 'rejected', by: 2, by_name: 'B', at: 'y', note: 'Trop cher' }] });
    expect(r.closed).toMatchObject({ stage: 'rejected', reason: 'Trop cher', by: 'B' });
  });
  it('corps envoyés', () => {
    expect(createBody({ unitId: '12', toStoreId: '2', subject: ' Gants ', lines: [{ itemId: '9', quantity: 100 }] })).toEqual({ deposit_id: 2, department_id: 12, subject: 'Gants', lines: [{ catalog_item_id: 9, quantity: 100 }] });
    // service demandeur = unité de structure : identifiant CORE + nom copié (150 caractères au plus), jamais avec un département
    expect(createBody({ unitId: '5', orgUnit: { id: '5', name: ' Maternité ' }, toStoreId: '2', subject: 'Gants', lines: [{ itemId: '9', quantity: 1 }] })).toEqual({ deposit_id: 2, org_unit_id: 5, unit_name: 'Maternité', subject: 'Gants', lines: [{ catalog_item_id: 9, quantity: 1 }] });
    expect(createBody({ unitId: '', toStoreId: '2', subject: 'Gants', lines: [{ itemId: '9', quantity: 1 }] })).not.toHaveProperty('org_unit_id');
    expect((createBody({ unitId: '5', orgUnit: { id: '5', name: 'x'.repeat(200) }, toStoreId: '2', subject: 'S', lines: [] }) as { unit_name: string }).unit_name).toHaveLength(150);
    expect(checkBody({ '9': { granted: 0 }, '10': { granted: 5, estimate: 200 } }, ' ok ')).toEqual({ lines: [{ catalog_item_id: 9, granted: 0 }, { catalog_item_id: 10, granted: 5, unit_price_minor: 200 }], note: 'ok' });
    expect(receiveBody({ lotNumber: ' L1 ', supplierName: 'X', accountId: '501', lines: [{ itemId: '9', quantity: 80, unitCost: 45, expiresAt: null }] })).toEqual({ lot_number: 'L1', supplier_name: 'X', account_id: 501, lines: [{ catalog_item_id: 9, quantity: 80, unit_cost_minor: 45 }] });
  });

  it('propose en « Livrer à » les magasins actifs renvoyés par l\'API, triés par nom (y compris ceux atteints via le service)', () => {
    const deposits = [
      { id: '1', name: 'Magasin principal', active: true },
      { id: '2', name: 'Magasin Ortho', active: true },
      { id: '3', name: 'Ancien dépôt', active: false },
    ];
    expect(deliverableStores(deposits).map((d) => d.id)).toEqual(['2', '1']);
    expect(deliverableStores([])).toEqual([]);
  });

  it("l'annulation est réservée au demandeur, avant tout passage à un supérieur", () => {
    const base = { created: { by: 'Bale', byId: '7', at: '' } } as never;
    const req = (status: string, validated?: { by: string; byId: string; at: string }) => ({ ...(base as object), status, ...(validated ? { validated } : {}) }) as never;
    expect(canCancel(req('submitted'), '7', true)).toBe(true);
    expect(canCancel(req('submitted'), '9', true)).toBe(false);
    expect(canCancel(req('submitted'), undefined, true)).toBe(false);
    expect(canCancel(req('submitted'), undefined, false)).toBe(true);
    expect(canCancel(req('validated', { by: 'Clarice', byId: '8', at: '' }), '7', true)).toBe(false);
    expect(canCancel(req('validated', { by: 'Bale', byId: '7', at: '' }), '7', true)).toBe(true);
    expect(canCancel(req('checked'), '7', true)).toBe(false);
    expect(canCancel(req('approved'), '7', true)).toBe(false);
  });
});
