import { BusinessRuleError } from '../_shared/business-error';
import { SERVICE_KEYS } from '../_shared/demo-people';
import type { UserAccount } from '../administration/data';
import { findDoctor } from '../administration/staff-rules';
import type { Patient } from '../patients/data';
import { resolvePatient } from '../patients/local-rules';
import { canTransition } from './clinical/logic';
import type { ClinicalStatus } from './clinical/model';
import type { Consultation, ConsultationReason } from './data';

/** Règles métier PURES des consultations en mode local (aucun accès au stockage). */

const REASONS: readonly ConsultationReason[] = ['firstVisit', 'followUp', 'control', 'vaccination', 'prenatal'];

/** Action de statut → statut cible. */
export const COMMAND_TARGET: Record<string, ClinicalStatus> = {
  start: 'inProgress',
  'await-results': 'awaitingResults',
  submit: 'toValidate',
  sign: 'signed',
  close: 'closed',
};

export interface FeeGate {
  state: 'valid' | 'expired' | 'none';
}

/**
 * Ouvre une consultation : patient actif résolu, service et motif valides, frais de consultation valides.
 * Sans frais valides, la consultation est refusée (l'exemption se fait en caisse, avec permission et motif tracés).
 */
/** Fin de validité d'une consultation : `days` jours après son ouverture (même heure). */
export function expiryOf(from: Date, days: number): string {
  const d = new Date(from.getTime());
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export function buildConsultation(
  input: Record<string, string>, patients: readonly Patient[], fee: FeeGate, now: Date, id: string, staff: readonly UserAccount[], defaultDays = 20, existing: readonly Consultation[] = [],
): Consultation {
  const patient = resolvePatient(input.patient ?? '', patients);
  const service = input.service as Consultation['service'];
  if (!SERVICE_KEYS.includes(service)) throw new BusinessRuleError('consultationServiceInvalid');
  const reason = input.reason as ConsultationReason;
  if (!REASONS.includes(reason)) throw new BusinessRuleError('consultationReasonInvalid');
  const doctor = findDoctor(input.practitioner ?? '', staff);
  if (!doctor) throw new BusinessRuleError('consultationPractitionerInvalid');
  const asked = (input.durationDays ?? '').trim();
  const durationDays = asked === '' ? defaultDays : Number(asked);
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) throw new BusinessRuleError('consultationDurationInvalid');
  // Une seule consultation par rendez-vous (comme le serveur) : la reprendre au lieu d'en ouvrir une seconde.
  const appointmentId = (input.appointmentId ?? '').trim();
  if (appointmentId && existing.some((c) => c.appointmentId === appointmentId)) throw new BusinessRuleError('consultationAlreadyOpen', { name: patient.fullName }, 'conflict');
  if (fee.state === 'expired') throw new BusinessRuleError('consultationFeeExpired', { name: patient.fullName }, 'conflict');
  if (fee.state !== 'valid') throw new BusinessRuleError('consultationFeeRequired', { name: patient.fullName }, 'conflict');
  return {
    id, patientId: patient.id, patientName: patient.fullName, practitioner: doctor.name, practitionerId: doctor.id,
    service, date: now.toISOString(), reason, status: 'draft', origin: appointmentId ? 'appointment' : 'walkIn', durationDays, expiresAt: expiryOf(now, durationDays),
    ...(appointmentId ? { appointmentId } : {}),
    ...((input.triageEntryId ?? '').trim() ? { triageEntryId: input.triageEntryId.trim() } : {}),
  };
}

export function applyConsultationCommand(row: Consultation, action: string): Consultation {
  const to = COMMAND_TARGET[action];
  if (!to) throw new BusinessRuleError('consultationTransitionInvalid', {}, 'conflict');
  if (!canTransition(row.status, to)) throw new BusinessRuleError('consultationTransitionInvalid', {}, 'conflict');
  return { ...row, status: to };
}
