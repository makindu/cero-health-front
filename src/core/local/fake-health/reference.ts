import { orgSource } from '@/modules/structure/org-service';
import { LOCAL_USERS } from '../roles';
import { paginate, route, type FakeRoute } from './router';
import { userNumber } from './store';

const UNITS = [
  { id: 1, code: 'MG', name: 'Médecine générale', unit_type: 'consultation', is_active: true },
  { id: 2, code: 'PED', name: 'Pédiatrie', unit_type: 'consultation', is_active: true },
  { id: 3, code: 'MAT', name: 'Maternité', unit_type: 'ward', is_active: true },
  { id: 4, code: 'URG', name: 'Urgences', unit_type: 'emergency', is_active: true },
  { id: 5, code: 'LAB', name: 'Laboratoire', unit_type: 'laboratory', is_active: true },
  { id: 6, code: 'PHA', name: 'Pharmacie', unit_type: 'pharmacy', is_active: true },
  { id: 7, code: 'CHI', name: 'Chirurgie', unit_type: 'ward', is_active: true },
];
const STAFF_TYPE: Record<string, string> = { doctor: 'doctor', nurse: 'nurse', labTech: 'lab_technician', pharmacist: 'pharmacist', cashier: 'cashier', receptionist: 'receptionist', wardManager: 'ward_manager', admin: 'administrator' };

const staff = () => LOCAL_USERS.map((u) => ({
  id: userNumber(u), user_id: userNumber(u), display_name: u.name.replace(' (démo)', ''), staff_type: STAFF_TYPE[u.role] ?? u.role, specialty: u.role === 'doctor' ? 'Médecine générale' : null,
  registration_number: null, care_unit_id: u.role === 'doctor' ? 1 : u.role === 'nurse' ? 4 : null, is_active: true,
}));

export const referenceRoutes: FakeRoute[] = [
  // Démo hors ligne : les services créés dans la structure de l'établissement s'ajoutent aux services d'exemple (rattachement des dépenses, etc.).
  route('GET', '/care-units', async ({ query }) => {
    const org = await orgSource.snapshot().catch(() => ({ units: [] as { id: string; code: string; name: string; active: boolean }[] }));
    const known = new Set(UNITS.map((u) => u.name.toLowerCase()));
    const own = org.units.filter((u) => u.active && !known.has(u.name.toLowerCase())).map((u) => ({ id: u.id, code: u.code, name: u.name, unit_type: 'ward', is_active: true }));
    return paginate(query.is_active === 'false' ? [] : [...UNITS, ...own], query);
  }),
  route('GET', '/staff-profiles', ({ query }) => paginate(staff().filter((s) => !query.staff_type || s.staff_type === query.staff_type), query)),
];
