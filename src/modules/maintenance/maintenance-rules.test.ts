import { describe, expect, it } from 'vitest';
import { maintenanceTable, type MaintenanceLabels } from './maintenance-doc';
import { maintenanceReport, validateMaintenance, validateTypeName, type MaintenanceRecord } from './maintenance-rules';

const step = { by: 'A', byId: 'a', at: '2026-11-01T08:00:00.000Z' };
const rec = (o: Partial<MaintenanceRecord> & { id: string }): MaintenanceRecord => ({ number: `MT-2026-${o.id}`, day: '2026-11-10', unitId: 'k', unitName: 'Kinésithérapie', kindName: 'Corrective', place: 'Salle 2', equipment: 'Climatiseur', kind: 'corrective', intervention: 'Remplacement du compresseur', technician: 'J. Mbuyi', external: false, created: step, ...o });
const KINDS = ['preventive', 'corrective', 'inspection', 'type-x'];
const ok = { day: '2026-11-10', unitId: 'k', place: '', equipment: 'Climatiseur', kind: 'corrective', intervention: 'Réparation', technician: 'J. Mbuyi' };

describe('règles de maintenance', () => {
  it('valide une intervention', () => {
    expect(validateMaintenance(ok, '2026-11-20', KINDS)).toBeNull();
    expect(validateMaintenance({ ...ok, day: '' }, '2026-11-20', KINDS)).toBe('dayRequired');
    expect(validateMaintenance({ ...ok, day: '2026-11-21' }, '2026-11-20', KINDS)).toBe('dayFuture');
    expect(validateMaintenance({ ...ok, unitId: '' }, '2026-11-20', KINDS)).toBe('unitRequired');
    expect(validateMaintenance({ ...ok, equipment: ' ' }, '2026-11-20', KINDS)).toBe('equipmentRequired');
    expect(validateMaintenance({ ...ok, kind: 'autre' }, '2026-11-20', KINDS)).toBe('kindInvalid');
    expect(validateMaintenance({ ...ok, intervention: '' }, '2026-11-20', KINDS)).toBe('interventionRequired');
    expect(validateMaintenance({ ...ok, technician: '  ' }, '2026-11-20', KINDS)).toBe('technicianRequired');
  });

  it('rapport : période, service, annulées exclues, tri par service puis date, totaux par type', () => {
    const all = [rec({ id: '1', day: '2026-11-12' }), rec({ id: '2', day: '2026-11-03', kind: 'preventive', kindName: 'Préventive' }), rec({ id: '3', unitId: 'p', unitName: 'Pharmacie', kind: 'inspection' }),
      rec({ id: '4', cancelled: { ...step, reason: 'erreur' } }), rec({ id: '5', day: '2026-10-30' }), rec({ id: '6', day: '2026-12-01' })];
    const r = maintenanceReport(all, '2026-11-01', '2026-11-30');
    expect(r.total).toBe(3);
    expect(r.byKind.map((k) => [k.kind, k.name, k.count])).toEqual([['corrective', 'Corrective', 1], ['inspection', 'Corrective', 1], ['preventive', 'Préventive', 1]]);
    expect(r.groups.map((g) => [g.unitName, g.items.map((i) => i.id)])).toEqual([['Kinésithérapie', ['2', '1']], ['Pharmacie', ['3']]]);
    expect(maintenanceReport(all, '2026-11-01', '2026-11-30', 'p').groups).toHaveLength(1);
    expect(maintenanceReport(all, '2027-01-01', '2027-01-31').total).toBe(0);
  });

  it('tableau : lignes, sous-total par service, TOTAL GÉNÉRAL ; technicien extérieur signalé', () => {
    const r = maintenanceReport([rec({ id: '1', external: true }), rec({ id: '3', unitId: 'p', unitName: 'Pharmacie' })], '2026-11-01', '2026-11-30');
    const l = { headers: ['d', 's', 'l', 'e', 't', 'i', 'te'], date: (d: string) => d, kind: (r: { kind: string }) => r.kind, kindCount: (k: { kind: string }) => k.kind, external: 'ext.', subtotal: (u: string, n: number) => `ST ${u} ${n}`, grandTotal: (n: number) => `TG ${n}` } as unknown as MaintenanceLabels;
    const t = maintenanceTable(r, l);
    expect(t.rows.map((x) => x[1])).toEqual(['Kinésithérapie', 'ST Kinésithérapie 1', 'Pharmacie', 'ST Pharmacie 1', 'TG 2']);
    expect(t.rows[0]?.[6]).toBe('J. Mbuyi (ext.)');
    expect(t.totalRows).toEqual([1, 3, 4]);
    expect(maintenanceTable(maintenanceReport([], '2026-11-01', '2026-11-30'), l).rows).toEqual([]);
  });

  it('nouveau type : nom obligatoire, court, jamais en double (accents et majuscules ignorés)', () => {
    const existing = [{ name: 'Préventive' }, { name: 'Désinfection' }];
    expect(validateTypeName('Nettoyage', existing)).toBeNull();
    expect(validateTypeName('  ', existing)).toBe('typeNameRequired');
    expect(validateTypeName('x'.repeat(61), existing)).toBe('typeNameTooLong');
    expect(validateTypeName('preventive', existing)).toBe('typeNameTaken');
    expect(validateTypeName('  DESINFECTION ', existing)).toBe('typeNameTaken');
  });
});
