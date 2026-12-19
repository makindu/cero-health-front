import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));
vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  return { ...original, env: { ...original.env, get localMode() { return mockEnv.localMode; } } };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { coveragesRef } from '../finance/collections';
import { patientsRef, socialCases as svc } from './case-service';

const year = new Date().getFullYear();
const grant = { household: '6 personnes', income: 'Aucune', dependents: 4, housing: 'Locataire', observations: 'Visite faite', recommendation: 'grant' as const };
const approval = { outcome: 'approved' as const, note: 'Famille sans ressources', categoryId: 'INDIGENT', contractId: 'ctr-a', validFrom: `${year}-01-01`, validTo: `${year + 1}-12-31` };

async function readState() {
  return runUnit(async (u) => ({ patient: await u.get(patientsRef, 'DEMO-P-001'), coverage: await u.list(coveragesRef) }));
}

describe('cas sociaux (mode local)', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => {
    mockEnv.localMode = true;
    setLocalDatabaseForTests(createMemoryDatabase());
    setLocalUser('local-user-admin');
  });

  it('parcours complet : demande, enquête, accord (couverture + catégorie), clôture (rétablissement)', async () => {
    const before = (await readState()).patient!.categoryId;
    const c = await svc.request({ patientId: 'DEMO-P-001', reason: 'Famille sans ressources, sans emploi' });
    expect(c.number).toBe(`CS-${year}-0001`);
    await expect(svc.request({ patientId: 'DEMO-P-001', reason: 'Seconde demande en parallèle' })).rejects.toMatchObject({ message: 'socialCases.caseOpen' });
    await expect(svc.decide(c.id, approval)).rejects.toMatchObject({ message: 'socialCases.badStatus' });
    await svc.startInvestigation(c.id);
    await expect(svc.decide(c.id, approval)).rejects.toMatchObject({ message: 'socialCases.investigationRequired' });
    await svc.saveInvestigation(c.id, grant);
    const done = await svc.decide(c.id, approval);
    expect(done.status).toBe('approved');
    let state = await readState();
    expect(state.patient!.categoryId).toBe('INDIGENT');
    const cov = state.coverage.find((x) => x.id === done.decision!.coverageId)!;
    expect(cov).toMatchObject({ patientId: 'DEMO-P-001', contractId: 'ctr-a', status: 'validated', coverageType: 'social', policyNumber: c.number });
    await expect(svc.close(c.id, '  ')).rejects.toMatchObject({ message: 'socialCases.closeReasonRequired' });
    const closed = await svc.close(c.id, 'Fin de la prise en charge');
    expect(closed.status).toBe('closed');
    state = await readState();
    expect(state.patient!.categoryId ?? 'PRIVATE').toBe(before ?? 'PRIVATE');
    expect(state.coverage.find((x) => x.id === cov.id)!.status).toBe('suspended');
  });

  it('refus motivé : aucune couverture, catégorie inchangée', async () => {
    const before = (await readState()).patient!.categoryId;
    const c = await svc.request({ patientId: 'DEMO-P-001', reason: 'Demande de prise en charge' });
    await svc.startInvestigation(c.id);
    await svc.saveInvestigation(c.id, { ...grant, recommendation: 'refuse' });
    await expect(svc.decide(c.id, { outcome: 'rejected', note: ' ' })).rejects.toMatchObject({ message: 'socialCases.noteRequired' });
    const r = await svc.decide(c.id, { outcome: 'rejected', note: 'Ressources suffisantes' });
    expect(r.status).toBe('rejected');
    expect((await readState()).patient!.categoryId).toBe(before);
    // Un nouveau cas est possible après un refus.
    await expect(svc.request({ patientId: 'DEMO-P-001', reason: 'Nouvelle demande après refus' })).resolves.toMatchObject({ number: `CS-${year}-0002` });
  });

  it("n'écrase pas une catégorie changée entre-temps, et refuse un contrat inconnu", async () => {
    const c = await svc.request({ patientId: 'DEMO-P-001', reason: 'Demande de prise en charge' });
    await svc.startInvestigation(c.id);
    await svc.saveInvestigation(c.id, grant);
    await expect(svc.decide(c.id, { ...approval, contractId: 'inconnu' })).rejects.toMatchObject({ message: 'socialCases.contractRequired' });
    await svc.decide(c.id, approval);
    await runUnit((u) => u.update(patientsRef, 'DEMO-P-001', (p) => ({ ...p, categoryId: 'SUBSCRIBER' })));
    await svc.close(c.id, 'Changement de situation');
    expect((await readState()).patient!.categoryId).toBe('SUBSCRIBER');
  });

  it('droits : sans la permission, tout est refusé', async () => {
    setLocalUser('local-user-nurse');
    await expect(svc.list()).rejects.toBeTruthy();
    await expect(svc.request({ patientId: 'DEMO-P-001', reason: 'Demande de prise en charge' })).rejects.toBeTruthy();
    setLocalUser('local-user-doctor');
    const c = await svc.request({ patientId: 'DEMO-P-001', reason: 'Demande de prise en charge' });
    await expect(svc.startInvestigation(c.id)).rejects.toBeTruthy();
    await expect(svc.close(c.id, 'x')).rejects.toBeTruthy();
  });
});
