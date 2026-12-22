import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});
vi.mock('../administration/data', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { DEMO_USERS: unknown[] }>();
  return { ...original, staffRepo: { list: async () => original.DEMO_USERS } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { orgSource } from '../structure/org-service';
import { civilDay } from '../structure/periods';
import { maintenance } from './maintenance-service';

describe('maintenance (mode local)', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => { mockEnv.localMode = true; setLocalDatabaseForTests(createMemoryDatabase()); setLocalUser('local-user-admin'); });
  const input = (unitId: string, o: Record<string, unknown> = {}) => ({ day: civilDay(new Date()), unitId, place: 'Salle 2', equipment: 'Climatiseur', kind: 'corrective', intervention: 'Remplacement du compresseur', technician: 'J. Mbuyi', external: false, ...o });

  it('enregistre, numérote, modifie et annule en gardant la trace', async () => {
    const unit = await orgSource.createUnit({ code: 'KINE', name: 'Kinésithérapie', parentId: null });
    const a = await maintenance.save(input(unit.id));
    const b = await maintenance.save(input(unit.id, { equipment: 'Groupe électrogène' }));
    expect(a.number).toMatch(/^MT-\d{4}-0001$/);
    expect(b.number).toMatch(/^MT-\d{4}-0002$/);
    expect(a).toMatchObject({ unitName: 'Kinésithérapie', technician: 'J. Mbuyi' });
    const edited = await maintenance.save({ ...input(unit.id, { technician: 'P. Kabila', external: true }), id: a.id });
    expect(edited).toMatchObject({ number: a.number, technician: 'P. Kabila', external: true });
    expect(edited.updated).toBeDefined();
    await expect(maintenance.cancel({ id: a.id, reason: '' })).rejects.toMatchObject({ message: 'maintenance.reasonRequired' });
    const cancelled = await maintenance.cancel({ id: a.id, reason: 'saisie en double' });
    expect(cancelled.cancelled?.reason).toBe('saisie en double');
    await expect(maintenance.cancel({ id: a.id, reason: 'encore' })).rejects.toMatchObject({ message: 'maintenance.alreadyCancelled' });
    await expect(maintenance.save({ ...input(unit.id), id: a.id })).rejects.toMatchObject({ message: 'maintenance.alreadyCancelled' });
    expect((await maintenance.list()).map((x) => x.number).sort()).toEqual([a.number, b.number]);
  });

  it('une personne qui encode peut ajouter un type, aussitôt utilisable ; pas de doublon', async () => {
    const unit = await orgSource.createUnit({ code: 'KINE', name: 'Kinésithérapie', parentId: null });
    expect((await maintenance.types()).map((x) => x.id)).toEqual(['preventive', 'corrective', 'inspection']);
    const type = await maintenance.addType('  Désinfection des salles ');
    expect(type).toMatchObject({ name: 'Désinfection des salles', active: true });
    await expect(maintenance.addType('désinfection des SALLES')).rejects.toMatchObject({ message: 'maintenance.typeNameTaken' });
    await expect(maintenance.addType('')).rejects.toMatchObject({ message: 'maintenance.typeNameRequired' });
    const saved = await maintenance.save(input(unit.id, { kind: type.id }));
    expect(saved).toMatchObject({ kind: type.id, kindName: 'Désinfection des salles' });
    await expect(maintenance.save(input(unit.id, { kind: 'type-inconnu' }))).rejects.toMatchObject({ message: 'maintenance.kindInvalid' });
    setLocalUser('local-user-nurse');
    await expect(maintenance.addType('Autre')).rejects.toThrow();
  });

  it('refuse une intervention incomplète, future ou sur un service inconnu', async () => {
    const unit = await orgSource.createUnit({ code: 'PH', name: 'Pharmacie', parentId: null });
    await expect(maintenance.save(input(unit.id, { technician: '' }))).rejects.toMatchObject({ message: 'maintenance.technicianRequired' });
    await expect(maintenance.save(input(unit.id, { day: '2999-01-01' }))).rejects.toMatchObject({ message: 'maintenance.dayFuture' });
    await expect(maintenance.save(input('inconnu'))).rejects.toMatchObject({ message: 'maintenance.unitUnknown' });
    expect(await maintenance.list()).toEqual([]);
  });

  it('un rôle sans le droit ne peut ni enregistrer ni voir', async () => {
    const unit = await orgSource.createUnit({ code: 'KINE', name: 'Kinésithérapie', parentId: null });
    setLocalUser('local-user-nurse');
    await expect(maintenance.save(input(unit.id))).rejects.toThrow();
    await expect(maintenance.list()).rejects.toThrow();
  });
});
