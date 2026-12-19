import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { staffRepo } from '../administration/data';
import { orgSource as svc } from './org-service';

describe('org-service (mode local)', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => {
    mockEnv.localMode = true;
    setLocalDatabaseForTests(createMemoryDatabase());
    setLocalUser('local-user-admin');
  });

  it('crée une hiérarchie, refuse un code déjà pris et une boucle', async () => {
    const dir = await svc.createUnit({ code: 'DIR', name: 'Direction', parentId: null });
    const dep = await svc.createUnit({ code: 'DMS', name: 'Médico-social', parentId: dir.id });
    await expect(svc.createUnit({ code: 'dir', name: 'Autre', parentId: null })).rejects.toMatchObject({ message: 'structure.codeTaken' });
    await expect(svc.updateUnit(dir.id, { code: 'DIR', name: 'Direction', parentId: dep.id })).rejects.toMatchObject({ message: 'structure.cycle' });
    const snap = await svc.snapshot();
    expect(snap.units.map((u) => u.code)).toEqual(['DIR', 'DMS']);
  });

  it("déplace une unité, désactive sans enfant actif et refuse la réactivation sous un parent désactivé", async () => {
    const a = await svc.createUnit({ code: 'A', name: 'A', parentId: null });
    const b = await svc.createUnit({ code: 'B', name: 'B', parentId: a.id });
    await expect(svc.setActive(a.id, false)).rejects.toMatchObject({ message: 'structure.hasActiveChildren' });
    await svc.setActive(b.id, false);
    await svc.setActive(a.id, false);
    await expect(svc.setActive(b.id, true)).rejects.toMatchObject({ message: 'structure.parentInactive' });
    await svc.setActive(a.id, true);
    await svc.setActive(b.id, true);
    const c = await svc.createUnit({ code: 'C', name: 'C', parentId: null });
    const moved = await svc.updateUnit(b.id, { code: 'B', name: 'B', parentId: c.id });
    expect(moved.parentId).toBe(c.id);
  });

  it("n'applique un modèle que sur une structure vide et fixe les niveaux", async () => {
    const count = await svc.applyTemplate('rehab', 'fr');
    expect(count).toBeGreaterThan(30);
    const snap = await svc.snapshot();
    expect(snap.levels).toEqual(['Direction', 'Département', 'Service', 'Sous-unité']);
    await expect(svc.applyTemplate('hospital', 'fr')).rejects.toMatchObject({ message: 'structure.notEmpty' });
  });

  it("refuse moins de niveaux que la profondeur de l'arbre", async () => {
    await svc.applyTemplate('rehab', 'fr');
    await expect(svc.saveLevels(['Direction', 'Département'])).rejects.toMatchObject({ message: 'structure.levelsTooFew' });
    expect(await svc.saveLevels(['A', 'B', 'C', 'D', ''])).toEqual(['A', 'B', 'C', 'D']);
  });

  it('importe atomiquement : tout ou rien', async () => {
    await svc.createUnit({ code: 'DIR', name: 'Direction', parentId: null });
    const ok = await svc.importUnits([
      { row: 2, code: 'DIR', name: 'Direction générale', parentCode: '', head: '' },
      { row: 3, code: 'X', name: 'X', parentCode: 'DIR', head: '' },
    ]);
    expect(ok).toEqual({ created: 1, updated: 1 });
    await expect(svc.importUnits([{ row: 2, code: 'Y', name: 'Y', parentCode: 'INCONNU', head: '' }])).rejects.toMatchObject({ message: 'structure.importInvalid' });
    expect((await svc.snapshot()).units.map((u) => u.code).sort()).toEqual(['DIR', 'X']);
  });

  it('rattache un responsable du personnel actif, refuse tout autre et laisse vide sinon', async () => {
    const staff = (await staffRepo.list()).filter((m) => m.status === 'active');
    const doctor = staff[0]!;
    const unit = await svc.createUnit({ code: 'D1', name: 'D1', parentId: null, headId: doctor.id });
    expect(unit).toMatchObject({ head: doctor.name, headId: doctor.id });
    await expect(svc.createUnit({ code: 'D2', name: 'D2', parentId: null, headId: 'STAFF-INCONNU' })).rejects.toMatchObject({ message: 'structure.headUnknown' });
    await expect(svc.createUnit({ code: 'D3', name: 'D3', parentId: null, head: 'Nom libre' })).resolves.not.toHaveProperty('head');
    const cleared = await svc.updateUnit(unit.id, { code: 'D1', name: 'D1', parentId: null });
    expect(cleared.head).toBeUndefined();
    expect(cleared.headId).toBeUndefined();
    expect((await svc.headCandidates()).some((m) => m.id === doctor.id)).toBe(true);
    const imported = await svc.importUnits([{ row: 2, code: 'D1', name: 'D1', parentCode: '', head: doctor.name.toUpperCase() }]);
    expect(imported).toEqual({ created: 0, updated: 1 });
    await expect(svc.importUnits([{ row: 2, code: 'D1', name: 'D1', parentCode: '', head: 'Personne Inconnue' }])).rejects.toMatchObject({ message: 'structure.importInvalid' });
  });

  it('refuse toute écriture sans la permission de gérer les services', async () => {
    setLocalUser('local-user-nurse');
    await expect(svc.createUnit({ code: 'Z', name: 'Z', parentId: null })).rejects.toMatchObject({ code: 'local_forbidden' });
    await expect(svc.applyTemplate('hospital', 'fr')).rejects.toMatchObject({ code: 'local_forbidden' });
    expect((await svc.snapshot()).units).toEqual([]);
  });
});
