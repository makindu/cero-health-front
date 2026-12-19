import { describe, expect, it } from 'vitest';
import { cleanInvestigation, isExpired, isOpen, isRunning, nextNumber, validateClose, validateDecision, validateRequest, type SocialCase } from './case-rules';

const base = (over: Partial<SocialCase> = {}): SocialCase => ({ id: 'c1', number: 'CS-2026-0001', patientId: 'P1', patientName: 'Patient Un', status: 'investigating', requestedAt: '2026-12-01T08:00:00.000Z', requestedBy: 'u1', reason: 'Famille sans ressources', events: [], investigation: { household: 'x', income: '', dependents: 3, housing: '', observations: '', recommendation: 'grant' }, ...over });
const TODAY = '2026-12-19';
const approve = { outcome: 'approved' as const, note: '', categoryId: 'INDIGENT', contractId: 'ctr-s', validFrom: '2026-12-19', validTo: '2027-06-30' };

describe('cas sociaux : règles', () => {
  it('numérotation par année', () => {
    expect(nextNumber([], 2026)).toBe('CS-2026-0001');
    expect(nextNumber([base({ number: 'CS-2026-0009' }), base({ number: 'CS-2025-0050' })], 2026)).toBe('CS-2026-0010');
  });
  it('demande : motif suffisant, patient requis, un seul cas ouvert par patient', () => {
    expect(validateRequest([], { patientId: '', reason: 'Famille sans ressources' }, TODAY)).toBe('patientRequired');
    expect(validateRequest([], { patientId: 'P1', reason: 'court' }, TODAY)).toBe('reasonShort');
    expect(validateRequest([base()], { patientId: 'P1', reason: 'Nouvelle demande urgente' }, TODAY)).toBe('caseOpen');
    expect(validateRequest([base({ status: 'rejected' })], { patientId: 'P1', reason: 'Nouvelle demande urgente' }, TODAY)).toBeNull();
    expect(validateRequest([base({ status: 'approved', decision: { at: '', by: '', outcome: 'approved', note: '', validTo: '2026-12-01' } })], { patientId: 'P1', reason: 'Nouvelle demande urgente' }, TODAY)).toBeNull();
  });
  it('accord en cours / expiré', () => {
    const c = base({ status: 'approved', decision: { at: '', by: '', outcome: 'approved', note: '', validTo: '2026-12-19' } });
    expect(isRunning(c, TODAY)).toBe(true);
    expect(isExpired(c, '2026-12-20')).toBe(true);
    expect(isOpen(c, '2026-12-20')).toBe(false);
  });
  it('décision : enquête et recommandation exigées, période cohérente, refus motivé, pas de double accord', () => {
    expect(validateDecision(base({ status: 'requested' }), [], approve, TODAY)).toBe('badStatus');
    const { investigation: _drop, ...noInv } = base();
    expect(validateDecision(noInv as SocialCase, [], approve, TODAY)).toBe('investigationRequired');
    expect(validateDecision(base({ investigation: { ...base().investigation!, recommendation: '' } }), [], approve, TODAY)).toBe('recommendationRequired');
    expect(validateDecision(base(), [], { outcome: 'rejected', note: '  ' }, TODAY)).toBe('noteRequired');
    expect(validateDecision(base(), [], { outcome: 'rejected', note: 'Ressources suffisantes' }, TODAY)).toBeNull();
    expect(validateDecision(base(), [], { ...approve, categoryId: '' }, TODAY)).toBe('categoryRequired');
    expect(validateDecision(base(), [], { ...approve, contractId: '' }, TODAY)).toBe('contractRequired');
    expect(validateDecision(base(), [], { ...approve, validFrom: '2027-07-01' }, TODAY)).toBe('periodInvalid');
    expect(validateDecision(base(), [], { ...approve, validFrom: '2026-01-01', validTo: '2026-06-30' }, TODAY)).toBe('periodPast');
    const running = base({ id: 'c0', status: 'approved', decision: { at: '', by: '', outcome: 'approved', note: '', validTo: '2027-01-31' } });
    expect(validateDecision(base(), [running], approve, TODAY)).toBe('alreadyCovered');
    expect(validateDecision(base(), [], approve, TODAY)).toBeNull();
  });
  it('clôture : motif obligatoire, pas sur un dossier terminé', () => {
    expect(validateClose(base({ status: 'approved' }), ' ')).toBe('closeReasonRequired');
    expect(validateClose(base({ status: 'approved' }), 'Fin de prise en charge')).toBeNull();
    expect(validateClose(base({ status: 'closed' }), 'x')).toBe('badStatus');
    expect(validateClose(base({ status: 'rejected' }), 'x')).toBe('badStatus');
  });
  it("nettoyage de l'enquête", () => {
    expect(cleanInvestigation({ household: '  a   b ', income: '', dependents: -2, housing: '', observations: ' ok ', recommendation: 'grant' })).toMatchObject({ household: 'a b', dependents: null, observations: 'ok' });
    expect(cleanInvestigation({ household: '', income: '', dependents: 3.7, housing: '', observations: '', recommendation: '' }).dependents).toBe(3);
  });
});
