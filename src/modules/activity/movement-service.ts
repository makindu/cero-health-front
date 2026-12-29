import { assertPermission } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { consultationRepo } from '../consultations/data';
import { admissionsRef, roomsRef } from '../hospitalization/collections';
import { hospitalServiceService } from '../administration/data';
import { renameServices, serviceNames } from '../structure/care-links';
import { careLinksRef } from '../structure/care-links-store';
import { orgUnitsRef } from '../structure/org-service';
import { civilDay } from '../structure/periods';
import { eventsFromAdmissions, eventsFromConsultations, type MovementEvent } from './movement-rules';

/** Mouvements des malades (mode local) : lecture seule des admissions et des consultations ; aucune donnée clinique. */
export const movements = {
  async events(): Promise<MovementEvent[]> {
    assertPermission(PERMISSIONS.reports.activity);
    const dayOf = (iso: string): string => civilDay(new Date(iso));
    const [consultations, stay, services] = await Promise.all([
      consultationRepo.list(),
      runUnit(async (u) => ({ admissions: await u.list(admissionsRef), rooms: await u.list(roomsRef), links: await u.list(careLinksRef), org: await u.list(orgUnitsRef) })),
      hospitalServiceService.list({ page: 1, perPage: 500, search: '', filters: {}, sort: null }),
    ]);
    // Service de soins rattaché à une unité de la structure : le mouvement porte le nom de cette unité (sans lien, la clé du service est conservée).
    const names = serviceNames(services.rows, stay.links, stay.org);
    return renameServices([
      ...eventsFromAdmissions(stay.admissions, stay.rooms, dayOf),
      ...eventsFromConsultations(consultations.map((c) => ({ patientId: c.patientId, service: c.service, date: c.date })), stay.admissions, dayOf),
    ], names);
  },
};
