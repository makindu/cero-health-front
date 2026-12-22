/**
 * Mouvements des malades par service (règles pures) : entrées, sorties, transferts entre services et passages ambulatoires.
 * Un malade interné = une admission ; un passage ambulatoire = une consultation d'un malade qui n'est pas interné ce jour-là.
 * Les jours sont des jours civils locaux AAAA-MM-JJ ; une semaine commence le lundi.
 */
import type { Admission, DischargeOutcome, WardKey } from '../hospitalization/hospital-rules';

/** Ordre d'affichage des services d'hospitalisation. */
export const SERVICE_ORDER: readonly string[] = ['generalMedicine', 'pediatrics', 'maternity', 'emergency', 'surgery'];
export type Granularity = 'day' | 'week' | 'month';
export type MovementKind = 'admission' | 'discharge' | 'transferIn' | 'transferOut' | 'ambulatory';
export interface MovementEvent { day: string; service: string; kind: MovementKind; outcome?: DischargeOutcome }

export interface MovementCounts {
  admissions: number; discharges: number; deceased: number; referrals: number; againstAdvice: number;
  transfersIn: number; transfersOut: number; ambulatory: number;
}
export interface MovementRow extends MovementCounts { period: string; service: string }
export interface MovementReport { rows: MovementRow[]; totals: MovementCounts; byService: { service: string; counts: MovementCounts }[] }

export const emptyCounts = (): MovementCounts => ({ admissions: 0, discharges: 0, deceased: 0, referrals: 0, againstAdvice: 0, transfersIn: 0, transfersOut: 0, ambulatory: 0 });

/** Lundi de la semaine du jour donné. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Période (clé) à laquelle appartient un jour : le jour, le lundi de sa semaine, ou son mois (AAAA-MM). */
export function periodOf(day: string, granularity: Granularity): string {
  return granularity === 'day' ? day : granularity === 'week' ? weekStart(day) : day.slice(0, 7);
}

export interface RoomWard { id: string; ward: WardKey }
const dayFn = (iso: string, dayOf: (iso: string) => string): string => dayOf(iso);

/** Événements d'internement : admission, transferts entre services (un changement de lit dans le même service n'en est pas un) et sortie. */
export function eventsFromAdmissions(admissions: readonly Admission[], rooms: readonly RoomWard[], dayOf: (iso: string) => string): MovementEvent[] {
  const wardOfRoom = new Map(rooms.map((r) => [r.id, r.ward as string]));
  const out: MovementEvent[] = [];
  for (const a of admissions) {
    if (a.status === 'cancelled') continue;
    const wardAt = (i: number): string => wardOfRoom.get(a.stays[i]?.roomId ?? '') ?? a.ward;
    out.push({ day: dayFn(a.admittedAt, dayOf), service: wardAt(0), kind: 'admission' });
    for (let i = 1; i < a.stays.length; i += 1) {
      const from = wardAt(i - 1);
      const to = wardAt(i);
      if (from === to) continue;
      const day = dayFn(a.stays[i]!.from, dayOf);
      out.push({ day, service: from, kind: 'transferOut' }, { day, service: to, kind: 'transferIn' });
    }
    if (a.discharge) out.push({ day: dayFn(a.discharge.at, dayOf), service: wardAt(Math.max(0, a.stays.length - 1)), kind: 'discharge', outcome: a.discharge.outcome });
  }
  return out;
}

export interface ConsultationLite { patientId: string; service: string; date: string }

/** Passages ambulatoires : consultations d'un malade qui n'est pas interné ce jour-là (les consultations d'un interné relèvent de son séjour). */
export function eventsFromConsultations(consultations: readonly ConsultationLite[], admissions: readonly Admission[], dayOf: (iso: string) => string): MovementEvent[] {
  const stays = admissions.filter((a) => a.status !== 'cancelled').map((a) => ({ patientId: a.patientId, from: dayOf(a.admittedAt), to: a.discharge ? dayOf(a.discharge.at) : '9999-12-31' }));
  const out: MovementEvent[] = [];
  for (const c of consultations) {
    const day = dayOf(c.date);
    if (stays.some((s) => s.patientId === c.patientId && day >= s.from && day <= s.to)) continue;
    out.push({ day, service: c.service, kind: 'ambulatory' });
  }
  return out;
}

const bump = (c: MovementCounts, e: MovementEvent): void => {
  if (e.kind === 'admission') c.admissions += 1;
  else if (e.kind === 'transferIn') c.transfersIn += 1;
  else if (e.kind === 'transferOut') c.transfersOut += 1;
  else if (e.kind === 'ambulatory') c.ambulatory += 1;
  else {
    c.discharges += 1;
    if (e.outcome === 'deceased') c.deceased += 1;
    else if (e.outcome === 'referral') c.referrals += 1;
    else if (e.outcome === 'againstAdvice') c.againstAdvice += 1;
  }
};

/** Rapport de la période [from, to] (bornes comprises), groupé par période puis par service ; `order` fixe l'ordre des services. */
export function movementReport(events: readonly MovementEvent[], from: string, to: string, granularity: Granularity, order: readonly string[] = []): MovementReport {
  const cells = new Map<string, MovementRow>();
  const totals = emptyCounts();
  const per = new Map<string, MovementCounts>();
  for (const e of events) {
    if (e.day < from || e.day > to) continue;
    const period = periodOf(e.day, granularity);
    const key = `${period}|${e.service}`;
    const row = cells.get(key) ?? { period, service: e.service, ...emptyCounts() };
    bump(row, e);
    cells.set(key, row);
    bump(totals, e);
    const s = per.get(e.service) ?? emptyCounts();
    bump(s, e);
    per.set(e.service, s);
  }
  const rank = (s: string): number => { const i = order.indexOf(s); return i < 0 ? order.length : i; };
  const rows = [...cells.values()].sort((a, b) => a.period.localeCompare(b.period) || rank(a.service) - rank(b.service) || a.service.localeCompare(b.service));
  const byService = [...per.entries()].map(([service, counts]) => ({ service, counts })).sort((a, b) => rank(a.service) - rank(b.service) || a.service.localeCompare(b.service));
  return { rows, totals, byService };
}
