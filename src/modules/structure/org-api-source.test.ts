import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ list: [] as { method: string; path: string }[], replies: [] as { status: number; body: unknown }[] }));
vi.mock('@/core/auth/cero-id', () => ({
  coreCall: async (method: string, path: string) => {
    calls.list.push({ method, path });
    return calls.replies.shift() ?? { status: 200, body: { data: null } };
  },
}));

import { apiContext } from '@/core/api/api-context';
import { apiOrgSource as api, myOrgUnits } from './org-api-source';

const ok = (data: unknown) => calls.replies.push({ status: 200, body: { success: true, data } });
const raw = (id: number, code: string, parent: number | null, extra: Record<string, unknown> = {}) =>
  ({ id, code, name: `Unité ${code}`, parent_id: parent, head_user_id: null, head: null, is_active: true, sort_order: 1, ...extra });

describe('org-api-source (CERO ID CORE, lecture seule)', () => {
  beforeEach(() => { calls.list = []; calls.replies = []; apiContext.set({ facilityId: '42' }); });

  it("lit la structure de l'établissement actif et convertit les identifiants en texte", async () => {
    ok({ levels: ['Direction', 'Service'], units: [raw(1, 'DIR', null, { head_user_id: 7, head: 'Alice' }), raw(2, 'SRV', 1)] });
    const snap = await api.snapshot();
    expect(calls.list[0]).toEqual({ method: 'GET', path: '/api/v1/enterprises/42/structure' });
    expect(snap.levels).toEqual(['Direction', 'Service']);
    expect(snap.units[0]).toMatchObject({ id: '1', parentId: null, headId: '7', head: 'Alice', active: true });
    expect(snap.units[1]).toMatchObject({ id: '2', parentId: '1' });
    expect(snap.units[1]).not.toHaveProperty('headId');
  });

  it('lit les responsables possibles', async () => {
    ok([{ id: 7, name: 'Alice' }]);
    expect(await api.headCandidates()).toEqual([{ id: '7', name: 'Alice' }]);
    expect(calls.list[0]!.path).toBe('/api/v1/enterprises/42/structure/head-candidates');
  });

  it("lit SES unités (membre, responsable et sous-unités) sans droit sur la structure", async () => {
    ok([{ id: 4, code: 'PED', name: 'Pédiatrie', parent_id: 1, path: 'Direction' }, { id: 1, code: 'DIR', name: 'Direction', parent_id: null, path: '' }]);
    expect(await myOrgUnits()).toEqual([{ id: '4', name: 'Pédiatrie', path: 'Direction' }, { id: '1', name: 'Direction' }]);
    expect(calls.list[0]).toEqual({ method: 'GET', path: '/api/v1/enterprises/42/structure/my-units' });
  });

  it('distingue le manque de droit (403), le refus métier et la panne (500)', async () => {
    calls.replies.push({ status: 403, body: { success: false } });
    await expect(api.snapshot()).rejects.toMatchObject({ kind: 'forbidden', status: 403 });
    calls.replies.push({ status: 422, body: { errors: { problem: 'levelsTooFew' } } });
    await expect(api.snapshot()).rejects.toMatchObject({ message: 'structure.levelsTooFew' });
    calls.replies.push({ status: 500, body: null });
    await expect(api.snapshot()).rejects.toMatchObject({ kind: 'server' });
  });

  it('refuse sans établissement actif', async () => {
    apiContext.set({ facilityId: null });
    await expect(api.snapshot()).rejects.toMatchObject({ kind: 'config' });
  });

  it("ne modifie jamais la structure : tout se fait dans CERO ID CORE", async () => {
    await expect(api.createUnit({ code: 'A', name: 'A', parentId: null })).rejects.toMatchObject({ code: 'managed_in_core' });
    await expect(api.saveLevels(['A'])).rejects.toMatchObject({ code: 'managed_in_core' });
    await expect(api.importUnits([])).rejects.toMatchObject({ code: 'managed_in_core' });
    expect(calls.list).toHaveLength(0);
  });
});
