import type { Invoice } from '@/core/billing/invoice';
import { isExpired, isRunning, type CaseStatus, type SocialCase } from './case-rules';

export interface CaseSummary {
  byStatus: Record<CaseStatus, number>;
  /** Accords en cours à la date donnée. */
  running: number;
  /** Accords dont la période est terminée mais pas encore clôturés. */
  toClose: number;
  /** Cas en attente de traitement (demandés ou en enquête). */
  pending: number;
}

export function summarizeCases(cases: readonly SocialCase[], today: string): CaseSummary {
  const byStatus: Record<CaseStatus, number> = { requested: 0, investigating: 0, approved: 0, rejected: 0, closed: 0 };
  for (const c of cases) byStatus[c.status] += 1;
  return {
    byStatus,
    running: cases.filter((c) => isRunning(c, today)).length,
    toClose: cases.filter((c) => isExpired(c, today)).length,
    pending: byStatus.requested + byStatus.investigating,
  };
}

export interface Covered { currency: string; amount: number; patients: number; lines: number }

/**
 * Montants pris en charge par le fonds social : somme des parts « organisme » des lignes de factures non annulées qui portent
 * l'une des couvertures créées par un cas social, sur la période (jours civils inclus). Une couverture de cas social n'a qu'un patient.
 */
export function coveredBySocialFund(invoices: readonly Invoice[], coverageIds: ReadonlySet<string>, range: { from: string; to: string } | null, dayOf: (iso: string) => string): Covered[] {
  const out = new Map<string, { amount: number; patients: Set<string>; lines: number }>();
  for (const inv of invoices) {
    if (inv.status === 'cancelled') continue;
    if (range) { const d = dayOf(inv.createdAt); if (d < range.from || d > range.to) continue; }
    for (const line of inv.lines) {
      const mine = line.insurerShares.filter((s) => coverageIds.has(s.coverageId)).reduce((sum, s) => sum + s.amount, 0);
      if (mine === 0) continue;
      const cell = out.get(inv.currency) ?? { amount: 0, patients: new Set<string>(), lines: 0 };
      cell.amount += mine; cell.lines += 1; cell.patients.add(inv.patientId);
      out.set(inv.currency, cell);
    }
  }
  return [...out.entries()].map(([currency, v]) => ({ currency, amount: v.amount, patients: v.patients.size, lines: v.lines })).sort((a, b) => a.currency.localeCompare(b.currency));
}
