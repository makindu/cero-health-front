import { PERMISSIONS } from '@/core/permissions/permissions';

/**
 * Poste « responsable hospitalisation » : gère les lits et les admissions, sans être un poste financier
 * (ni encaissement, ni caisse). Son tableau de bord montre les lits et les patients à admettre, jamais
 * les montants (factures, assureurs, caisse) ni la file de triage.
 */
export function isWardDesk(can: (permission: string) => boolean): boolean {
  return can(PERMISSIONS.hospitalization.assignBed) && !can(PERMISSIONS.billing.pay) && !can(PERMISSIONS.cash.view);
}
