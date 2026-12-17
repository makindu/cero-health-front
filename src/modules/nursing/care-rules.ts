/**
 * Soins à donner à un patient ambulatoire : règles PURES de contrôle par rapport à l'ordonnance du médecin.
 * L'application ne calcule aucune dose : elle compare ce que l'infirmier donne à ce que le médecin a prescrit.
 *  - Plafond (bloquant) : le total donné ne dépasse jamais la quantité prescrite.
 *  - Alertes (à confirmer) : plus de prises dans la journée que la fréquence prescrite ; durée du traitement dépassée.
 *    Ces deux alertes ne s'appliquent que si la fréquence / la durée sont des nombres entiers (« 3 », pas « matin et soir »).
 * Pour aller au-delà, le médecin prescrit un complément : l'infirmier ne peut jamais forcer.
 */
import { round2 } from '@/utils/numbers';
import type { Rx } from '../prescriptions/rx-rules';
import type { ActOrder } from './act-rules';

export interface Administration {
  id: string;
  rxId: string;
  itemIndex: number;
  patientId: string;
  label: string;
  quantity: number;
  unit?: string;
  givenAt: string;
  givenBy: string;
  note?: string;
  /** Consultation à l'origine de l'ordonnance (absente si l'ordonnance n'est pas liée à une consultation). */
  consultationId?: string;
  /** « act » : acte prescrit (pansement, injection…) ; absent : médicament d'une ordonnance. Pour un acte, `rxId` porte l'identifiant de la prescription d'actes. */
  kind?: 'act';
  /** Vrai si cette prise a dépassé la quantité prescrite (autorisé par le réglage de l'établissement). */
  exceeded?: true;
}

export interface CareLine {
  kind: 'rx' | 'act';
  key: string;
  rxId: string;
  rxNumber: string;
  consultationId?: string;
  itemIndex: number;
  patientId: string;
  label: string;
  unit?: string;
  dosage: string;
  frequency: string;
  duration: string;
  prescriber: string;
  prescribedAt: string;
  prescribed: number;
  given: number;
  remaining: number;
  /** Nombre de prises enregistrées le jour considéré. */
  takesToday: number;
  lastGivenAt?: string;
}

export type CareIssue = { code: 'exceedsPrescription' | 'quantityInvalid'; params: Record<string, string | number> };
export type CareWarning = { code: 'frequencyExceeded' | 'durationExceeded' | 'exceedsAllowed'; params: Record<string, string | number> };

export interface CareCheck {
  blocked?: CareIssue;
  warnings: CareWarning[];
  /** Vrai si la prise dépasse l'ordonnance et que le réglage de l'établissement l'autorise. */
  exceeded?: true;
}

export interface CareOptions {
  /** Réglage Administration : l'infirmier peut dépasser la quantité prescrite (refus strict par défaut). */
  allowExceed?: boolean;
}

/** Clé du réglage Administration (valeur « true » pour autoriser le dépassement). */
export const CARE_EXCEED_KEY = 'care.allowExceed';

const sameDay = (a: string | Date, b: string | Date): boolean => new Date(a).toDateString() === new Date(b).toDateString();
const wholeNumber = (text: string): number | null => (/^\d+$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null);

/**
 * Une ligne de soins par médicament des ordonnances DISPENSÉES du patient, et par acte des prescriptions d'actes passées en paramètre
 * (à l'appelant de ne fournir que celles qui sont actives ET réglées selon l'assurance puis la catégorie du patient).
 */
export function careLines(rxs: readonly Rx[], administrations: readonly Administration[], patientId: string, now: Date, acts: readonly ActOrder[] = []): CareLine[] {
  const lines: CareLine[] = [];
  for (const rx of rxs) {
    if (rx.patientId !== patientId || rx.status !== 'dispensed') continue;
    rx.items.forEach((item, itemIndex) => {
      const mine = administrations.filter((a) => a.kind !== 'act' && a.rxId === rx.id && a.itemIndex === itemIndex);
      const given = round2(mine.reduce((sum, a) => sum + a.quantity, 0));
      const last = [...mine].sort((a, b) => b.givenAt.localeCompare(a.givenAt))[0];
      lines.push({
        kind: 'rx', key: `${rx.id}#${itemIndex}`, rxId: rx.id, rxNumber: rx.number, consultationId: rx.consultationId, itemIndex, patientId, label: item.label, unit: item.unit,
        dosage: item.dosage, frequency: item.frequency, duration: item.duration, prescriber: rx.prescriber, prescribedAt: rx.prescribedAt,
        prescribed: item.quantity, given, remaining: Math.max(0, round2(item.quantity - given)),
        takesToday: mine.filter((a) => sameDay(a.givenAt, now)).length, lastGivenAt: last?.givenAt,
      });
    });
  }
  for (const order of acts) {
    if (order.patientId !== patientId || order.status !== 'active') continue;
    order.lines.forEach((line, itemIndex) => {
      const mine = administrations.filter((a) => a.kind === 'act' && a.rxId === order.id && a.itemIndex === itemIndex);
      const given = round2(mine.reduce((sum, a) => sum + a.quantity, 0));
      const last = [...mine].sort((a, b) => b.givenAt.localeCompare(a.givenAt))[0];
      lines.push({
        kind: 'act', key: `${order.id}#${itemIndex}`, rxId: order.id, rxNumber: order.number, consultationId: order.consultationId, itemIndex, patientId, label: line.label,
        dosage: '', frequency: '', duration: '', prescriber: order.prescriber, prescribedAt: order.prescribedAt,
        prescribed: line.quantity, given, remaining: Math.max(0, round2(line.quantity - given)),
        takesToday: mine.filter((a) => sameDay(a.givenAt, now)).length, lastGivenAt: last?.givenAt,
      });
    });
  }
  return lines.sort((a, b) => b.prescribedAt.localeCompare(a.prescribedAt) || a.itemIndex - b.itemIndex);
}

/** Contrôle d'une administration de `quantity` sur une ligne de soins. */
export function checkAdministration(line: CareLine, quantity: number, now: Date, options: CareOptions = {}): CareCheck {
  if (!Number.isFinite(quantity) || quantity <= 0 || round2(quantity) !== quantity) return { blocked: { code: 'quantityInvalid', params: {} }, warnings: [] };
  const over = round2(line.given + quantity) > line.prescribed;
  const params = { prescribed: line.prescribed, given: line.given, remaining: line.remaining, label: line.label };
  if (over && !options.allowExceed) return { blocked: { code: 'exceedsPrescription', params }, warnings: [] };
  const warnings: CareWarning[] = [];
  if (over) warnings.push({ code: 'exceedsAllowed', params });
  const perDay = wholeNumber(line.frequency);
  if (perDay !== null && line.takesToday + 1 > perDay) warnings.push({ code: 'frequencyExceeded', params: { max: perDay, today: line.takesToday, label: line.label } });
  const days = wholeNumber(line.duration);
  if (days !== null) {
    const elapsed = Math.floor((new Date(now.toDateString()).getTime() - new Date(new Date(line.prescribedAt).toDateString()).getTime()) / 86_400_000);
    if (elapsed >= days) warnings.push({ code: 'durationExceeded', params: { days, elapsed: elapsed + 1, label: line.label } });
  }
  return { warnings, ...(over ? { exceeded: true as const } : {}) };
}
