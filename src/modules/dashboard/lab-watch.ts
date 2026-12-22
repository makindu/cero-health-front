import { localDayKey } from '../appointments/scheduling';
import type { LabOrderView } from '../laboratory/lab-service';
import type { LabStatus } from '../laboratory/lab-rules';

/** Où en sont les examens : une demande avance de « demandé » à « validé », chaque étape a son responsable. */
export interface LabWatch {
  counts: { requested: number; collected: number; inProgress: number; resultEntered: number; validatedToday: number };
  urgent: number;
  /** Demandes non prélevées parce que le patient n'a pas encore payé. */
  awaitingPayment: number;
  /** Délai moyen entre la demande et la validation, pour les examens validés aujourd'hui. */
  avgMinutes: number | null;
  /** Les plus pressants d'abord : urgents, puis du plus ancien au plus récent. */
  queue: LabOrderView[];
}

const ACTIVE: readonly LabStatus[] = ['requested', 'collected', 'inProgress', 'resultEntered'];

export function labWatch(orders: readonly LabOrderView[], day: string, queueSize = 6): LabWatch {
  const counts = { requested: 0, collected: 0, inProgress: 0, resultEntered: 0, validatedToday: 0 };
  let urgent = 0;
  let awaitingPayment = 0;
  const delays: number[] = [];
  const active: LabOrderView[] = [];
  for (const v of orders) {
    const o = v.order;
    if (o.status === 'validated') {
      if (o.validation && localDayKey(o.validation.at) === day) {
        counts.validatedToday += 1;
        delays.push(Math.max(0, Math.round((new Date(o.validation.at).getTime() - new Date(o.requestedAt).getTime()) / 60_000)));
      }
      continue;
    }
    if (!ACTIVE.includes(o.status)) continue;
    counts[o.status as keyof typeof counts] += 1;
    if (o.priority === 'urgent') urgent += 1;
    if (o.status === 'requested' && !v.paymentCleared) awaitingPayment += 1;
    active.push(v);
  }
  active.sort((a, b) => Number(b.order.priority === 'urgent') - Number(a.order.priority === 'urgent') || a.order.requestedAt.localeCompare(b.order.requestedAt));
  return { counts, urgent, awaitingPayment, avgMinutes: delays.length ? Math.round(delays.reduce((s, n) => s + n, 0) / delays.length) : null, queue: active.slice(0, queueSize) };
}
