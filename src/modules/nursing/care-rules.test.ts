import { describe, expect, it } from 'vitest';
import type { Rx } from '../prescriptions/rx-rules';
import type { ActOrder } from './act-rules';
import { careLines, checkAdministration, type Administration } from './care-rules';

const rx = (over: Partial<Rx> = {}): Rx => ({
  id: 'rx1', number: 'RX-2026-00001', patientId: 'p1', patientName: 'Test', prescriber: 'Médecin', prescribedAt: '2026-12-17T08:00:00.000Z', status: 'dispensed', note: '',
  items: [{ label: 'Ceftriaxone ampoule', dosage: '1', frequency: '1', duration: '10', quantity: 10, instructions: '', unit: 'ampoule' }], ...over,
});
const given = (n: number, day = '2026-12-17T09:00:00.000Z'): Administration[] => Array.from({ length: n }, (_, i) => ({
  id: `a${i}${day}`, rxId: 'rx1', itemIndex: 0, patientId: 'p1', label: 'x', quantity: 1, givenAt: day, givenBy: 'Inf',
}));
const NOW = new Date(2026, 11, 18, 10, 0);

const actOrder = (over: Partial<ActOrder> = {}): ActOrder => ({
  id: 'act1', number: 'ACT-2026-00001', patientId: 'p1', patientName: 'Test', prescriber: 'Médecin', prescribedAt: '2026-12-17T08:00:00.000Z', status: 'active', note: '', invoiceId: 'inv1',
  lines: [{ catalogItemId: 'cat-12', code: 'NUR-PANS', label: 'Pansement', quantity: 5 }], ...over,
});

describe('soins à donner', () => {
  it('ajoute les actes prescrits, sans mélanger leurs prises avec celles des médicaments', () => {
    const mixed: Administration[] = [{ id: 'x', rxId: 'act1', itemIndex: 0, patientId: 'p1', label: 'Pansement', quantity: 2, givenAt: '2026-12-17T09:00:00.000Z', givenBy: 'Inf', kind: 'act' }];
    const lines = careLines([rx({ id: 'act1' })], mixed, 'p1', NOW, [actOrder()]);
    const act = lines.find((l) => l.kind === 'act');
    const drug = lines.find((l) => l.kind === 'rx');
    expect(act).toMatchObject({ prescribed: 5, given: 2, remaining: 3, label: 'Pansement' });
    expect(drug?.given).toBe(0);
  });

  it("n'inclut pas un acte annulé ni celui d'un autre patient, et bloque aussi le dépassement des actes", () => {
    expect(careLines([], [], 'p1', NOW, [actOrder({ status: 'cancelled' }), actOrder({ id: 'a2', patientId: 'p2' })])).toHaveLength(0);
    const [line] = careLines([], [], 'p1', NOW, [actOrder()]);
    expect(checkAdministration(line!, 6, NOW).blocked?.code).toBe('exceedsPrescription');
    expect(checkAdministration(line!, 5, NOW).blocked).toBeUndefined();
  });

  it('ne propose que les ordonnances dispensées du patient', () => {
    expect(careLines([rx(), rx({ id: 'rx2', status: 'validated' }), rx({ id: 'rx3', patientId: 'p2' })], [], 'p1', NOW)).toHaveLength(1);
  });

  it('calcule prescrit, donné et reste', () => {
    const [line] = careLines([rx()], given(4), 'p1', NOW);
    expect(line).toMatchObject({ prescribed: 10, given: 4, remaining: 6 });
  });

  it('bloque tout dépassement de la quantité prescrite', () => {
    const [line] = careLines([rx()], given(10), 'p1', NOW);
    expect(checkAdministration(line!, 1, NOW).blocked?.code).toBe('exceedsPrescription');
    const [nine] = careLines([rx()], given(9), 'p1', NOW);
    expect(checkAdministration(nine!, 2, NOW).blocked?.code).toBe('exceedsPrescription');
    expect(checkAdministration(nine!, 1, NOW).blocked).toBeUndefined();
  });

  it("autorise le dépassement seulement si le réglage l'a permis, avec une alerte", () => {
    const [line] = careLines([rx()], given(10), 'p1', NOW);
    const allowed = checkAdministration(line!, 1, NOW, { allowExceed: true });
    expect(allowed.blocked).toBeUndefined();
    expect(allowed.exceeded).toBe(true);
    expect(allowed.warnings.map((w) => w.code)).toContain('exceedsAllowed');
    expect(checkAdministration(line!, 1, NOW).blocked?.code).toBe('exceedsPrescription');
  });

  it('garde le lien avec la consultation', () => {
    const [line] = careLines([rx({ consultationId: 'c1' })], [], 'p1', NOW);
    expect(line?.consultationId).toBe('c1');
  });

  it('refuse une quantité invalide', () => {
    const [line] = careLines([rx()], [], 'p1', NOW);
    for (const q of [0, -1, 1.234, Number.NaN]) expect(checkAdministration(line!, q, NOW).blocked?.code).toBe('quantityInvalid');
  });

  it('alerte si on dépasse la fréquence du jour', () => {
    const [line] = careLines([rx()], given(1, new Date(2026, 11, 18, 7, 0).toISOString()), 'p1', NOW);
    expect(checkAdministration(line!, 1, NOW).warnings.map((w) => w.code)).toContain('frequencyExceeded');
    const [first] = careLines([rx()], [], 'p1', NOW);
    expect(checkAdministration(first!, 1, NOW).warnings).toEqual([]);
  });

  it('alerte si la durée du traitement est dépassée', () => {
    const [line] = careLines([rx({ prescribedAt: '2026-12-01T08:00:00.000Z' })], [], 'p1', NOW);
    expect(checkAdministration(line!, 1, NOW).warnings.map((w) => w.code)).toContain('durationExceeded');
  });

  it('sans fréquence ni durée numériques, seul le plafond protège', () => {
    const text = rx({ items: [{ label: 'X', dosage: '1', frequency: 'matin et soir', duration: 'une semaine', quantity: 3, instructions: '' }] });
    const [line] = careLines([text], [], 'p1', NOW);
    expect(checkAdministration(line!, 1, NOW).warnings).toEqual([]);
  });
});
