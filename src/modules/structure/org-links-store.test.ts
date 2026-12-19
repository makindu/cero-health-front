import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { orgSource } from './org-service';
import { orgLinks } from './org-links-store';

describe('rattachements HEALTH (mode local)', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => {
    mockEnv.localMode = true;
    setLocalDatabaseForTests(createMemoryDatabase());
    setLocalUser('local-user-admin');
  });

  it('enregistre, modifie et retire un rattachement ; refuse une unité inconnue ou désactivée', async () => {
    const lab = await orgSource.createUnit({ code: 'LAB', name: 'Laboratoire', parentId: null });
    const old = await orgSource.createUnit({ code: 'OLD', name: 'Ancien', parentId: null });
    await orgSource.setActive(old.id, false);
    expect(await orgLinks.save([{ kind: 'family', key: 'laboratory', unitId: lab.id }, { kind: 'item', key: 'LAB-GLY', unitId: lab.id }])).toBe(2);
    expect((await orgLinks.list()).map((l) => l.id).sort()).toEqual(['family:laboratory', 'item:LAB-GLY']);
    await expect(orgLinks.save([{ kind: 'family', key: 'pharmacy', unitId: 'inconnu' }])).rejects.toMatchObject({ message: 'structure.linkUnitUnknown' });
    await expect(orgLinks.save([{ kind: 'family', key: 'pharmacy', unitId: old.id }])).rejects.toMatchObject({ message: 'structure.linkUnitInactive' });
    await orgLinks.save([{ kind: 'item', key: 'LAB-GLY', unitId: null }]);
    expect((await orgLinks.list()).find((l) => l.id === 'item:LAB-GLY')!.unitId).toBeNull();
  });

  it('crée un groupe, y rattache des prestations ; refuse un doublon de prestation ou un groupe inconnu', async () => {
    const kine = await orgSource.createUnit({ code: 'KIN', name: 'Kinésithérapie', parentId: null });
    await orgLinks.save([{ kind: 'group', key: 'G1', unitId: kine.id }], [{ id: 'G1', name: 'Kinésithérapie', itemCodes: ['K1', 'K2'], active: true }]);
    expect((await orgLinks.groups()).map((g) => g.name)).toEqual(['Kinésithérapie']);
    await expect(orgLinks.save([], [{ id: 'G2', name: 'Autre', itemCodes: ['K2'], active: true }])).rejects.toMatchObject({ message: 'structure.groupItemTwice' });
    await expect(orgLinks.save([{ kind: 'group', key: 'GX', unitId: kine.id }])).rejects.toMatchObject({ message: 'structure.linkInvalid' });
    await orgLinks.save([{ kind: 'group', key: 'G1', unitId: null }], [{ id: 'G1', name: 'Kinésithérapie', itemCodes: ['K1'], active: false }]);
    expect((await orgLinks.groups())[0]!.active).toBe(false);
  });

  it("refuse à qui n'a pas le droit de gérer la structure", async () => {
    setLocalUser('local-user-nurse');
    await expect(orgLinks.save([{ kind: 'family', key: 'laboratory', unitId: null }])).rejects.toBeTruthy();
  });
});
