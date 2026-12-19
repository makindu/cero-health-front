import { describe, expect, it } from 'vitest';
import type { Invoice, InvoiceLine } from '@/core/billing/invoice';
import { coveredBySocialFund, summarizeCases } from './case-report';
import type { SocialCase } from './case-rules';

const c = (id: string, status: SocialCase['status'], validTo?: string): SocialCase => ({ id, number: id, patientId: id, patientName: id, status, requestedAt: '', requestedBy: '', reason: '', events: [], ...(validTo ? { decision: { at: '', by: '', outcome: 'approved' as const, note: '', validTo } } : {}) });
const line = (shares: { coverageId: string; amount: number }[]): InvoiceLine => ({ insurerShares: shares } as unknown as InvoiceLine);
const inv = (id: string, patientId: string, lines: InvoiceLine[], over: Partial<Invoice> = {}): Invoice => ({ id, patientId, currency: 'USD', status: 'paid', createdAt: '2026-12-10T10:00:00', lines, ...over } as unknown as Invoice);

describe('rapport des cas sociaux', () => {
  it('compte par état, en cours, à clôturer, en attente', () => {
    const s = summarizeCases([c('1', 'requested'), c('2', 'investigating'), c('3', 'approved', '2026-12-31'), c('4', 'approved', '2026-12-01'), c('5', 'rejected'), c('6', 'closed')], '2026-12-19');
    expect(s).toMatchObject({ running: 1, toClose: 1, pending: 2 });
    expect(s.byStatus.closed).toBe(1);
  });
  it('montants pris en charge : seulement les couvertures sociales, hors factures annulées et hors période', () => {
    const ids = new Set(['cov-a', 'cov-b']);
    const day = (iso: string) => iso.slice(0, 10);
    const list = [
      inv('1', 'P1', [line([{ coverageId: 'cov-a', amount: 700 }, { coverageId: 'autre', amount: 50 }]), line([{ coverageId: 'cov-a', amount: 300 }])]),
      inv('2', 'P2', [line([{ coverageId: 'cov-b', amount: 500 }])]),
      inv('3', 'P2', [line([{ coverageId: 'cov-b', amount: 999 }])], { status: 'cancelled' }),
      inv('4', 'P1', [line([{ coverageId: 'cov-a', amount: 111 }])], { createdAt: '2026-10-01T10:00:00' }),
      inv('5', 'P3', [line([{ coverageId: 'cov-a', amount: 40 }])], { currency: 'CDF' }),
    ];
    const r = coveredBySocialFund(list, ids, { from: '2026-12-01', to: '2026-12-31' }, day);
    expect(r).toEqual([{ currency: 'CDF', amount: 40, patients: 1, lines: 1 }, { currency: 'USD', amount: 1500, patients: 2, lines: 3 }]);
    expect(coveredBySocialFund(list, ids, null, day).find((x) => x.currency === 'USD')!.amount).toBe(1611);
  });
});
