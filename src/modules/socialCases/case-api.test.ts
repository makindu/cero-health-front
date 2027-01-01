import { describe, expect, it } from 'vitest';
import { caseFromApi, reportFromApi } from './case-api';
import { isRunning } from './case-rules';

describe('cas sociaux du serveur', () => {
  it('lit une demande qui vient d\'être faite', () => {
    const c = caseFromApi({
      id: 4, number: 'CS-2027-0001', patient_id: 12, patient_name: 'Marie K.', status: 'requested', requested_at: '2027-01-01T08:00:00Z', requested_by: 'Dr Paul', reason: 'Famille sans revenu',
      investigator: null, investigation: null, decision: null, closure: null, events: [{ at: '2027-01-01T08:00:00Z', by: 'Dr Paul', kind: 'requested', note: 'Famille sans revenu' }],
    });
    expect(c).toMatchObject({ id: '4', patientId: '12', status: 'requested', requestedBy: 'Dr Paul' });
    expect(c.investigation).toBeUndefined();
    expect(c.decision).toBeUndefined();
    expect(c.investigator).toBeUndefined();
    expect(c.events).toEqual([{ at: '2027-01-01T08:00:00Z', by: 'Dr Paul', kind: 'requested', note: 'Famille sans revenu' }]);
  });

  it('lit l\'enquête, l\'accord et le journal avec les noms d\'événements de l\'application', () => {
    const c = caseFromApi({
      id: 5, number: 'CS-2027-0002', patient_id: 3, patient_name: 'Jean', status: 'approved', requested_at: 't', requested_by: 'a', reason: 'r', investigator: 'Assistante',
      investigation: { household: '5 personnes', income: '', dependents: 3, housing: '', observations: 'ok', recommendation: 'grant' },
      decision: { at: 'd', by: 'Chef', outcome: 'approved', note: 'Accord', category_code: 'INDIGENT', previous_category_code: 'PRIVATE', contract_id: 9, coverage_id: 21, valid_from: '2027-01-01', valid_to: '2027-12-31' },
      closure: null,
      events: [{ kind: 'investigation_started', at: 'a', by: 'x', note: null }, { kind: 'investigation_saved', at: 'b', by: 'x' }, { kind: 'approved', at: 'c', by: 'y', note: 'Accord' }],
    });
    expect(c.investigator).toBe('Assistante');
    expect(c.investigation).toEqual({ household: '5 personnes', income: '', housing: '', observations: 'ok', dependents: 3, recommendation: 'grant' });
    expect(c.decision).toMatchObject({ outcome: 'approved', categoryId: 'INDIGENT', previousCategoryId: 'PRIVATE', contractId: '9', coverageId: '21', validFrom: '2027-01-01', validTo: '2027-12-31' });
    expect(c.events.map((e) => e.kind)).toEqual(['investigationStarted', 'investigationSaved', 'approved']);
    expect(isRunning(c, '2027-06-01')).toBe(true);
    expect(isRunning(c, '2028-01-01')).toBe(false);
  });

  it('un refus et une clôture sont lus sans période ni couverture', () => {
    const c = caseFromApi({ id: 6, status: 'closed', decision: { outcome: 'rejected', note: 'Revenus suffisants', at: 'd', by: 'Chef' }, closure: { at: 'z', by: 'Chef', reason: 'Abandon' }, investigation: { recommendation: 'refuse', dependents: null } });
    expect(c.decision).toEqual({ at: 'd', by: 'Chef', outcome: 'rejected', note: 'Revenus suffisants' });
    expect(c.closure).toEqual({ at: 'z', by: 'Chef', reason: 'Abandon' });
    expect(c.investigation?.dependents).toBeNull();
    expect(c.investigation?.recommendation).toBe('refuse');
  });

  it('lit le suivi et les montants pris en charge par le fonds social', () => {
    const r = reportFromApi({
      summary: { by_status: { requested: 1, investigating: 2, approved: 3, rejected: 0, closed: 4 }, running: 2, to_close: 1, pending: 3 },
      covered: [{ currency: 'USD', amount_minor: 1000, patients: 1, lines: 2 }],
    });
    expect(r.summary).toEqual({ byStatus: { requested: 1, investigating: 2, approved: 3, rejected: 0, closed: 4 }, running: 2, toClose: 1, pending: 3 });
    expect(r.covered).toEqual([{ currency: 'USD', amount: 1000, patients: 1, lines: 2 }]);
    expect(reportFromApi({}).covered).toEqual([]);
  });
});
