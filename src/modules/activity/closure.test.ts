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

import { EXPENSES } from '@/core/local/fake-health/expenses';
import { createMemoryDatabase } from '@/core/local/memory-database';
import { setLocalDatabaseForTests } from '@/core/local/open';
import { setLocalUser } from '@/core/local/session';
import { runUnit } from '@/core/local/unit-of-work';
import { civilDay } from '../structure/periods';
import { SECTION_IDS } from './closure-sections';
import { closures, monthRange } from './closure-service';

const pending = { id: 'x1', account_id: 1, account_name: 'Fournitures médicales', care_unit_id: null, currency: 'USD', amount_minor: 500, motif: 'test', done_on: '2020-02-10', state: 'pending' as const, validated_at: null, cancel_reason: '', created_by: 'a', created_at: '2020-02-10T08:00:00.000Z', fund_id: '' };

describe('clôture mensuelle', () => {
  afterEach(() => setLocalDatabaseForTests(null));
  beforeEach(() => { mockEnv.localMode = true; setLocalDatabaseForTests(createMemoryDatabase()); setLocalUser('local-user-admin'); });

  it('bornes d\'un mois', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02').to).toBe('2028-02-29');
    expect(monthRange('2026-12').to).toBe('2026-12-31');
  });

  it('clôture un mois révolu une seule fois et fige les chiffres', async () => {
    const c = await closures.close({ month: '2020-01', note: ' fin de mois ' });
    expect(c).toMatchObject({ id: '2020-01', month: '2020-01', note: 'fin de mois', schema: 2 });
    expect(Object.keys(c.sections).sort()).toEqual([...SECTION_IDS].sort());
    expect(c.sections.observations).toEqual({ v: 1, data: { text: 'fin de mois' } });
    expect(c.sections.supply).toEqual({ v: 1, data: { created: 0, received: 0, receivedAmount: 0, rejected: 0, cancelled: 0 } });
    expect((await closures.list()).map((x) => x.month)).toEqual(['2020-01']);
    await expect(closures.close({ month: '2020-01' })).rejects.toMatchObject({ message: 'activity.alreadyClosed' });
  });

  it('refuse le mois en cours, un mois mal écrit, et un mois avec une dépense à valider', async () => {
    await expect(closures.close({ month: civilDay(new Date()).slice(0, 7) })).rejects.toMatchObject({ message: 'activity.monthNotOver' });
    await expect(closures.close({ month: '2020-13' })).rejects.toMatchObject({ message: 'activity.badMonth' });
    await runUnit((u) => u.insert(EXPENSES, pending));
    await expect(closures.close({ month: '2020-02' })).rejects.toMatchObject({ message: 'activity.pendingExpenses' });
    await runUnit((u) => u.update(EXPENSES, 'x1', (x) => ({ ...x, state: 'validated' as const })));
    await expect(closures.close({ month: '2020-02' })).resolves.toMatchObject({ month: '2020-02' });
  });

  it('sans le droit de clôturer, rien n\'est enregistré', async () => {
    setLocalUser('local-user-cashier');
    await expect(closures.close({ month: '2020-01' })).rejects.toThrow();
    setLocalUser('local-user-admin');
    expect(await closures.list()).toEqual([]);
  });
});
