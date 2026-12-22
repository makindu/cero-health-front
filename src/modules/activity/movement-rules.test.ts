import { describe, expect, it } from 'vitest';
import type { Admission } from '../hospitalization/hospital-rules';
import { movementTable } from './movement-doc';
import { eventsFromAdmissions, eventsFromConsultations, movementReport, periodOf, weekStart } from './movement-rules';

const dayOf = (iso: string): string => iso.slice(0, 10);
const rooms = [{ id: 'r1', ward: 'generalMedicine' as const }, { id: 'r2', ward: 'surgery' as const }, { id: 'r3', ward: 'generalMedicine' as const }];
const adm = (p: Partial<Admission> & { id: string; patientId: string }): Admission => ({
  number: p.id, patientName: 'X', ward: 'generalMedicine', status: 'admitted', admittedAt: '2026-12-01T08:00:00Z', admittedBy: 'a', attending: 'd', reason: 'r',
  stays: [{ bedId: 'b1', roomId: 'r1', from: '2026-12-01T08:00:00Z', by: 'a' }], ...p,
});

describe('mouvements des malades', () => {
  it('périodes : jour, lundi de la semaine, mois', () => {
    expect(weekStart('2026-12-22')).toBe('2026-12-21');
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
    expect(weekStart('2026-12-27')).toBe('2026-12-21');
    expect(periodOf('2026-12-22', 'day')).toBe('2026-12-22');
    expect(periodOf('2026-12-22', 'week')).toBe('2026-12-21');
    expect(periodOf('2026-12-22', 'month')).toBe('2026-12');
  });

  it('admission, transfert entre services (pas entre lits d\'un même service) et sortie par issue', () => {
    const a = adm({ id: 'a1', patientId: 'p1', stays: [
      { bedId: 'b1', roomId: 'r1', from: '2026-12-01T08:00:00Z', by: 'a' },
      { bedId: 'b2', roomId: 'r3', from: '2026-12-02T08:00:00Z', by: 'a', reason: 'lit' },
      { bedId: 'b3', roomId: 'r2', from: '2026-12-03T08:00:00Z', by: 'a', reason: 'chirurgie' },
    ], status: 'discharged', discharge: { at: '2026-12-05T10:00:00Z', by: 'a', outcome: 'deceased', note: '' } });
    const events = eventsFromAdmissions([a, adm({ id: 'a2', patientId: 'p2', status: 'cancelled' })], rooms, dayOf);
    expect(events.map((e) => `${e.day}:${e.service}:${e.kind}`)).toEqual([
      '2026-12-01:generalMedicine:admission', '2026-12-03:generalMedicine:transferOut', '2026-12-03:surgery:transferIn', '2026-12-05:surgery:discharge',
    ]);
    const r = movementReport(events, '2026-12-01', '2026-12-31', 'month', ['generalMedicine', 'surgery']);
    expect(r.totals).toMatchObject({ admissions: 1, discharges: 1, deceased: 1, transfersIn: 1, transfersOut: 1 });
    expect(r.rows).toHaveLength(2);
    expect(r.byService.map((s) => s.service)).toEqual(['generalMedicine', 'surgery']);
  });

  it('ambulatoires : une consultation d\'un malade interné ce jour-là n\'est pas comptée', () => {
    const a = adm({ id: 'a1', patientId: 'p1', status: 'discharged', discharge: { at: '2026-12-05T10:00:00Z', by: 'a', outcome: 'normal', note: '' } });
    const events = eventsFromConsultations([
      { patientId: 'p1', service: 'generalMedicine', date: '2026-12-03T09:00:00Z' },
      { patientId: 'p1', service: 'generalMedicine', date: '2026-12-09T09:00:00Z' },
      { patientId: 'p9', service: 'pediatrics', date: '2026-12-03T09:00:00Z' },
    ], [a], dayOf);
    expect(events.map((e) => `${e.day}:${e.service}`)).toEqual(['2026-12-09:generalMedicine', '2026-12-03:pediatrics']);
  });

  it('rapport : bornes comprises, regroupement par semaine, tableau avec totaux', () => {
    const events = [
      { day: '2026-12-20', service: 'pediatrics', kind: 'admission' as const },
      { day: '2026-12-21', service: 'pediatrics', kind: 'admission' as const },
      { day: '2026-12-27', service: 'pediatrics', kind: 'ambulatory' as const },
      { day: '2026-12-28', service: 'pediatrics', kind: 'ambulatory' as const },
    ];
    const r = movementReport(events, '2026-12-21', '2026-12-27', 'week');
    expect(r.rows).toEqual([expect.objectContaining({ period: '2026-12-21', service: 'pediatrics', admissions: 1, ambulatory: 1 })]);
    const table = movementTable(r, { title: 't', period: 'p', generated: 'g', empty: 'e', subtotal: 'Sous-total', grandTotal: 'TOTAL GÉNÉRAL', headers: ['a'], periodLabel: (p) => p, serviceLabel: (s) => s, number: String, signature: [] });
    expect(table.rows).toHaveLength(3);
    expect(table.totalRows).toEqual([1, 2]);
    expect(table.rows[1]?.[0]).toBe('Sous-total');
    expect(table.rows[2]?.[0]).toBe('TOTAL GÉNÉRAL');
    expect(movementTable(movementReport([], '2026-12-01', '2026-12-31', 'day'), { title: 't', period: 'p', generated: 'g', empty: 'e', subtotal: 'Sous-total', grandTotal: 'TOTAL GÉNÉRAL', headers: [], periodLabel: (p) => p, serviceLabel: (s) => s, number: String, signature: [] }).rows).toEqual([]);
  });
});
