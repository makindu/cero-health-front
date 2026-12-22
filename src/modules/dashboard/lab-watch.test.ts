import { describe, expect, it } from 'vitest';
import type { LabOrderView } from '../laboratory/lab-service';
import { labWatch } from './lab-watch';

const at = (h: number, m = 0) => new Date(2026, 10, 14, h, m).toISOString();
const order = (id: string, status: string, requestedAt: string, extra: Record<string, unknown> = {}, cleared = true): LabOrderView =>
  ({ order: { id, status, requestedAt, priority: 'routine', ...extra }, paymentCleared: cleared }) as unknown as LabOrderView;

describe('suivi du laboratoire', () => {
  const day = '2026-11-14';
  it('compte chaque étape, les urgences, les demandes bloquées par le paiement et le délai moyen du jour', () => {
    const w = labWatch([
      order('1', 'requested', at(8), {}, false),
      order('2', 'requested', at(9), { priority: 'urgent' }),
      order('3', 'collected', at(7)),
      order('4', 'inProgress', at(7, 30)),
      order('5', 'resultEntered', at(6)),
      order('6', 'validated', at(6), { validation: { at: at(8) } }),
      order('7', 'validated', at(6), { validation: { at: at(7) } }),
      order('8', 'validated', new Date(2026, 10, 13, 6).toISOString(), { validation: { at: new Date(2026, 10, 13, 8).toISOString() } }),
      order('9', 'cancelled', at(6)),
    ], day);
    expect(w.counts).toEqual({ requested: 2, collected: 1, inProgress: 1, resultEntered: 1, validatedToday: 2 });
    expect(w.urgent).toBe(1);
    expect(w.awaitingPayment).toBe(1);
    expect(w.avgMinutes).toBe(90);
    expect(w.queue.map((v) => v.order.id)).toEqual(['2', '5', '3', '4', '1']);
  });
  it('aucun examen validé aujourd’hui : pas de délai moyen', () => {
    expect(labWatch([], day).avgMinutes).toBeNull();
  });
});
