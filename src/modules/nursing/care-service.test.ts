import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ localMode: true }));

vi.mock('@/core/config/env', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown> & { env: Record<string, unknown> }>();
  const env = {
    ...original.env,
    get localMode() {
      return mockEnv.localMode;
    },
  };
  return { ...original, env };
});

import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { writeSetting } from '../settings/app-settings';
import { CARE_EXCEED_KEY } from './care-rules';
import { runUnit } from '@/core/local/unit-of-work';
import { rxRef } from '../prescriptions/rx-service';
import { careService } from './care-service';

describe('care-service', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(async () => {
    mockEnv.localMode = true;
    setLocalDatabaseForTests(createMemoryDatabase());
    setLocalUser('local-user-nurse');
    await runUnit(async (u) => {
      await u.put(rxRef, {
        id: 'rx-care', number: 'RX-2026-90001', patientId: 'p1', patientName: 'Test', prescriber: 'Médecin', prescribedAt: new Date().toISOString(), status: 'dispensed', note: '',
        items: [{ label: 'Ampoule', dosage: '1', frequency: 'matin et soir', duration: 'une semaine', quantity: 2, instructions: '' }],
      });
    });
  });

  it('refuse au-delà de la quantité prescrite', async () => {
    await careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1 });
    await careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1 });
    await expect(careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1 })).rejects.toMatchObject({ message: 'care.exceedsPrescription' });
  });

  it("permet le dépassement avec confirmation quand l'administration l'autorise, et le trace", async () => {
    setLocalUser('local-user-admin');
    await writeSetting(CARE_EXCEED_KEY, 'true');
    setLocalUser('local-user-nurse');
    await careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 2 });
    await expect(careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1 })).rejects.toMatchObject({ message: 'care.confirmRequired' });
    const row = await careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1, confirmed: true });
    expect(row.exceeded).toBe(true);
  });

  it("relie le soin à la consultation de l'ordonnance", async () => {
    await runUnit(async (u) => { await u.update(rxRef, 'rx-care', (r) => ({ ...r, consultationId: 'c-42' })); });
    const row = await careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1 });
    expect(row.consultationId).toBe('c-42');
  });

  it('refuse sans permission de soins', async () => {
    setLocalUser('local-user-cashier');
    await expect(careService.give({ rxId: 'rx-care', itemIndex: 0, quantity: 1 })).rejects.toBeTruthy();
  });
});
