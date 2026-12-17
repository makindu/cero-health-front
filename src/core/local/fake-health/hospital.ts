import { admissionsRef, bedsRef, roomsRef } from '@/modules/hospitalization/collections';
import type { Bed, Room, WardKey } from '@/modules/hospitalization/hospital-rules';
import { PERMISSIONS as P, hasPermission } from '@/core/permissions/permissions';
import { defineCollection, runUnit, type Unit } from '../unit-of-work';
import { conflict, forbidden, invalid, newId, notFound, ok, route, type FakeRoute } from './router';
import { currentUser } from './store';

/**
 * Hospitalisation du mode local : les chambres et les lits sont ceux du plan des lits (mêmes collections) ;
 * les demandes d'hospitalisation sont propres à ce faux serveur. Rien n'est supprimé : une chambre ou un lit « supprimé » est retiré du plan.
 */
const WARD_OF_UNIT: Record<string, WardKey> = { '1': 'generalMedicine', '2': 'pediatrics', '3': 'maternity', '4': 'emergency', '7': 'surgery' };
const wardOf = (v: unknown): WardKey | undefined => {
  const s = String(v ?? '');
  return WARD_OF_UNIT[s] ?? (Object.values(WARD_OF_UNIT).includes(s as WardKey) ? (s as WardKey) : undefined);
};

interface RequestRow {
  id: string; patient_id: string; care_unit_id: WardKey; reason: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; requested_at: string;
  decided_by_staff_id: number | null; decided_at: string | null; decision_note: string; admission_id: string | null; [k: string]: unknown;
}
const REQUESTS = defineCollection<RequestRow>('fake-hosp-requests');
const DISABLED = 'Désactivé';

const can = (permission: string): boolean => hasPermission(currentUser().permissions, permission);
const dailyItem = (kind: Room['kind']): string => (kind === 'private' ? 'cat-09' : 'cat-08');
const bedIsActive = (b: Bed): boolean => !(b.status === 'maintenance' && b.maintenanceReason === DISABLED);

async function patientName(id: string): Promise<string> {
  const { patientRepo } = await import('@/modules/patients/data');
  return (await patientRepo.get(id))?.fullName ?? `Patient n°${id}`;
}

async function roomView(u: Unit, room: Room) {
  const beds = (await u.list(bedsRef)).filter((b) => b.roomId === room.id && !b.retired).sort((a, b) => a.label.localeCompare(b.label));
  return { id: room.id, care_unit_id: room.ward, code: room.code, kind: room.kind, is_active: room.inactive !== true, beds: beds.map((b) => ({ id: b.id, label: b.label, status: b.status, is_active: bedIsActive(b) })) };
}

async function activeRoom(u: Unit, id: string): Promise<Room> {
  const room = await u.get(roomsRef, id);
  if (!room || room.retired) throw notFound('Chambre');
  return room;
}
async function activeBed(u: Unit, id: string): Promise<Bed> {
  const bed = await u.get(bedsRef, id);
  if (!bed || bed.retired) throw notFound('Lit');
  return bed;
}

export const hospitalRoutes: FakeRoute[] = [
  // ── Configuration des chambres et des lits ───────────────────────────────────────────────────────────────
  route('GET', '/rooms', () => runUnit(async (u) => ok(await Promise.all((await u.list(roomsRef)).filter((r) => !r.retired).sort((a, b) => a.code.localeCompare(b.code)).map((r) => roomView(u, r)))))),

  route('POST', '/rooms', ({ body }) => runUnit(async (u) => {
    const ward = wardOf(body.care_unit_id);
    const code = String(body.code ?? '').trim();
    const kind = body.kind === 'private' ? 'private' : 'standard';
    if (!ward) throw invalid('care_unit_id', 'Ce service n’a pas de chambres : choisissez un service d’hospitalisation.');
    if (code === '') throw invalid('code', 'Le numéro de chambre est obligatoire.');
    if ((await u.list(roomsRef)).some((r) => !r.retired && r.ward === ward && r.code.toLowerCase() === code.toLowerCase())) throw invalid('code', 'Ce numéro de chambre existe déjà dans ce service.');
    const room: Room = { id: newId('room'), ward, code, kind, dailyItemId: dailyItem(kind) };
    await u.insert(roomsRef, room, { action: 'room:create' });
    return ok(await roomView(u, room));
  })),

  route('PATCH', '/rooms/:id', ({ path, body }) => runUnit(async (u) => {
    const room = await activeRoom(u, path.id!);
    const beds = (await u.list(bedsRef)).filter((b) => b.roomId === room.id && !b.retired);
    if ('code' in body && String(body.code).trim() === '') throw invalid('code', 'Le numéro de chambre est obligatoire.');
    const code = 'code' in body ? String(body.code).trim() : room.code;
    if (code.toLowerCase() !== room.code.toLowerCase() && (await u.list(roomsRef)).some((r) => !r.retired && r.ward === room.ward && r.code.toLowerCase() === code.toLowerCase())) throw invalid('code', 'Ce numéro de chambre existe déjà dans ce service.');
    if ('is_active' in body) {
      const active = body.is_active === true;
      if (!active && beds.some((b) => b.status === 'occupied')) throw conflict('Une chambre avec un patient hospitalisé ne peut pas être désactivée.');
      for (const b of beds) {
        if (!active && b.status !== 'maintenance') await u.update(bedsRef, b.id, (x): Bed => ({ ...x, status: 'maintenance', maintenanceReason: DISABLED }), { action: 'bed:disable' });
        if (active && !bedIsActive(b)) await u.update(bedsRef, b.id, (x): Bed => ({ ...x, status: 'free', maintenanceReason: undefined }), { action: 'bed:enable' });
      }
    }
    const kind = 'kind' in body ? (body.kind === 'private' ? 'private' : 'standard') : room.kind;
    const next = await u.update(roomsRef, room.id, (r) => ({ ...r, code, kind, dailyItemId: dailyItem(kind), inactive: 'is_active' in body ? body.is_active !== true : r.inactive }), { action: 'room:update' });
    return ok(await roomView(u, next));
  })),

  route('DELETE', '/rooms/:id', ({ path }) => runUnit(async (u) => {
    const room = await activeRoom(u, path.id!);
    const beds = (await u.list(bedsRef)).filter((b) => b.roomId === room.id && !b.retired);
    if (beds.some((b) => b.status === 'occupied')) throw conflict('Une chambre avec un patient hospitalisé ne peut pas être supprimée.');
    for (const b of beds) await u.update(bedsRef, b.id, (x) => ({ ...x, retired: true }), { action: 'bed:retire' });
    await u.update(roomsRef, room.id, (r) => ({ ...r, retired: true }), { action: 'room:retire' });
    return ok({});
  })),

  route('POST', '/beds', ({ body }) => runUnit(async (u) => {
    const room = await activeRoom(u, String(body.room_id ?? ''));
    const label = String(body.label ?? '').trim();
    if (label === '') throw invalid('label', 'Le nom du lit est obligatoire.');
    if ((await u.list(bedsRef)).some((b) => !b.retired && b.roomId === room.id && b.label.toLowerCase() === label.toLowerCase())) throw invalid('label', 'Ce nom de lit existe déjà dans la chambre.');
    const bed: Bed = { id: newId('bed'), roomId: room.id, label, status: room.inactive ? 'maintenance' : 'free', ...(room.inactive ? { maintenanceReason: DISABLED } : {}) };
    await u.insert(bedsRef, bed, { action: 'bed:create' });
    return ok({ id: bed.id, label, status: bed.status, is_active: bedIsActive(bed) });
  })),

  route('PATCH', '/beds/:id', ({ path, body }) => runUnit(async (u) => {
    const bed = await activeBed(u, path.id!);
    if ('label' in body && String(body.label).trim() === '') throw invalid('label', 'Le nom du lit est obligatoire.');
    if ('is_active' in body && body.is_active !== true && bed.status === 'occupied') throw conflict('Un lit occupé ne peut pas être désactivé.');
    const next = await u.update(bedsRef, bed.id, (b): Bed => {
      const renamed = 'label' in body ? { ...b, label: String(body.label).trim() } : b;
      if (!('is_active' in body)) return renamed;
      if (body.is_active !== true) return b.status === 'maintenance' ? renamed : { ...renamed, status: 'maintenance', maintenanceReason: DISABLED };
      return bedIsActive(b) ? renamed : { ...renamed, status: 'free', maintenanceReason: undefined };
    }, { action: 'bed:update' });
    return ok({ id: next.id, label: next.label, status: next.status, is_active: bedIsActive(next) });
  })),

  route('DELETE', '/beds/:id', ({ path }) => runUnit(async (u) => {
    const bed = await activeBed(u, path.id!);
    if (bed.status === 'occupied') throw conflict('Un lit occupé ne peut pas être supprimé.');
    await u.update(bedsRef, bed.id, (b) => ({ ...b, retired: true }), { action: 'bed:retire' });
    return ok({});
  })),

  // ── Demandes d'hospitalisation ───────────────────────────────────────────────────────────────────────────
  route('GET', '/hospitalization-requests', () => runUnit(async (u) => {
    const admissions = await u.list(admissionsRef);
    const open = (await u.list(REQUESTS)).filter((r) => (r.status === 'pending' || r.status === 'approved')
      // Suivie d'une admission du même patient : la demande n'est plus à traiter.
      && !admissions.some((a) => a.patientId === r.patient_id && a.status !== 'cancelled' && a.admittedAt >= r.requested_at));
    const names = new Map<string, string>();
    for (const r of open) if (!names.has(r.patient_id)) names.set(r.patient_id, await patientName(r.patient_id));
    return ok(open.sort((a, b) => b.requested_at.localeCompare(a.requested_at)).map((r) => ({ ...r, patient: { full_name: names.get(r.patient_id) }, can_decide: r.status === 'pending' && can(P.hospitalization.decide) })));
  })),
  route('GET', '/admission-requests', () => ok([])),

  route('POST', '/hospitalization-requests', ({ body }) => runUnit(async (u) => {
    const ward = wardOf(body.care_unit_id);
    const patientId = String(body.patient_id ?? '').trim();
    const reason = String(body.reason ?? '').trim();
    if (patientId === '') throw invalid('patient_id', 'Choisissez un patient.');
    if (!ward) throw invalid('care_unit_id', 'Choisissez un service d’hospitalisation.');
    if (reason.length < 5) throw invalid('reason', 'Le motif doit faire au moins 5 caractères.');
    if ((await u.list(REQUESTS)).some((r) => r.patient_id === patientId && (r.status === 'pending' || r.status === 'approved'))) throw conflict('Une demande est déjà ouverte pour ce patient.');
    const row: RequestRow = { id: newId('hreq'), patient_id: patientId, care_unit_id: ward, reason, status: 'pending', requested_at: u.now.toISOString(), decided_by_staff_id: null, decided_at: null, decision_note: '', admission_id: null };
    await u.insert(REQUESTS, row);
    return ok({ ...row, patient: { full_name: await patientName(patientId) }, can_decide: can(P.hospitalization.decide) });
  })),

  route('POST', '/hospitalization-requests/:id/actions/:action', ({ path, body }) => runUnit(async (u) => {
    const r = await u.get(REQUESTS, path.id!);
    if (!r) throw notFound('Demande');
    const action = path.action;
    if (!['approve', 'reject', 'cancel'].includes(action!)) throw notFound('Action');
    const note = String(body.note ?? '').trim();
    if (note.length < 5) throw invalid('note', 'Le motif doit faire au moins 5 caractères.');
    if (action !== 'cancel' && !can(P.hospitalization.decide)) throw forbidden('Seul un médecin peut valider ou refuser une demande.');
    if (r.status !== 'pending') throw conflict('Cette demande a déjà été traitée.');
    const status: RequestRow['status'] = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled';
    const next = await u.update(REQUESTS, r.id, (x): RequestRow => ({ ...x, status, decision_note: note, decided_at: u.now.toISOString() }), { action: `hosp-request:${action}` });
    return ok({ ...next, patient: { full_name: await patientName(next.patient_id) }, can_decide: false });
  })),
];
