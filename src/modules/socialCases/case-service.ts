import { HEALTH_ENDPOINTS } from '@/core/api/contracts/health-endpoints';
import { assertPermission } from '@/core/local/session';
import { collectionNameFor } from '@/core/local/repository';
import { defineCollection, runUnit, type Unit } from '@/core/local/unit-of-work';
import { PERMISSIONS } from '@/core/permissions/permissions';
import type { PatientCoverage } from '@/core/pricing/types';
import { BusinessRuleError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { casesApi } from './case-api';
import { contractsRef, coveragesRef, invoicesRef, organizationsRef } from '../finance/collections';
import { coveredBySocialFund, summarizeCases, type CaseSummary, type Covered } from './case-report';
import { DEMO_PATIENTS, type Patient } from '../patients/data';
import { categoriesRef } from '../patients/payment-policy';
import { DEFAULT_CATEGORY_ID } from '../patients/categories';
import {
  cleanInvestigation, nextNumber, validateClose, validateDecision, validateRequest, type CaseEvent, type CaseProblem, type DecisionInput, type Investigation, type SocialCase,
} from './case-rules';

export const SOCIAL_CASES_COLLECTION = 'health-social-cases-local';
export const socialCasesRef = defineCollection<SocialCase>(SOCIAL_CASES_COLLECTION);
/** Dossier patient : mêmes données que le module Patients (on n'y lit que le nom et la catégorie, on n'y écrit que la catégorie). */
export const patientsRef = defineCollection<Patient>(collectionNameFor(HEALTH_ENDPOINTS.patients.collection), DEMO_PATIENTS);

const P = PERMISSIONS.socialCases;
const refuse = (code: CaseProblem | string, params: Record<string, string | number> = {}): never => { throw new BusinessRuleError(`socialCases.${code}`, params, 'validation'); };
const missing = (): never => { throw new BusinessRuleError('socialCases.notFound', {}, 'conflict'); };
const dayOf = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const event = (u: Unit, kind: CaseEvent['kind'], note?: string): CaseEvent => ({ at: u.now.toISOString(), by: u.ctx.actor.name, kind, ...(note ? { note } : {}) });

export interface PatientChoice { id: string; fullName: string; fileNumber: string }
export interface DecisionOptions {
  categories: { id: string; label: string; description: string }[];
  contracts: { id: string; label: string; organization: string; validFrom: string; validTo: string }[];
  defaultCategoryId: string;
}

async function load(u: Unit, id: string): Promise<SocialCase> {
  return (await u.get(socialCasesRef, id)) ?? missing();
}

export const socialCases = {
  async list(): Promise<SocialCase[]> {
    if (referenceFromApi()) return casesApi.list();   // le serveur applique les règles et vérifie les droits
    assertPermission(P.view);
    const rows = await runUnit((u) => u.list(socialCasesRef));
    return rows.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  },

  /** Chiffres du suivi : état des cas (à la date du jour) et montants pris en charge par le fonds social sur la période (null = depuis toujours). */
  async report(range: { from: string; to: string } | null): Promise<{ summary: CaseSummary; covered: Covered[] }> {
    if (referenceFromApi()) return casesApi.report(range);   // le serveur applique les règles et vérifie les droits
    assertPermission(P.view);
    return runUnit(async (u) => {
      const [cases, invoices] = await Promise.all([u.list(socialCasesRef), u.list(invoicesRef)]);
      const ids = new Set(cases.map((c) => c.decision?.coverageId).filter((x): x is string => Boolean(x)));
      return { summary: summarizeCases(cases, dayOf(u.now)), covered: coveredBySocialFund(invoices, ids, range, (iso) => dayOf(new Date(iso))) };
    });
  },

  async patients(): Promise<PatientChoice[]> {
    if (referenceFromApi()) return casesApi.patients();   // le serveur applique les règles et vérifie les droits
    assertPermission(P.request);
    const rows = await runUnit((u) => u.list(patientsRef));
    return rows.filter((p) => p.mergedInto === undefined).map((p) => ({ id: p.id, fullName: p.fullName, fileNumber: p.fileNumber }));
  },

  async decisionOptions(): Promise<DecisionOptions> {
    if (referenceFromApi()) return casesApi.decisionOptions();   // le serveur applique les règles et vérifie les droits
    assertPermission(P.decide);
    return runUnit(async (u) => {
      const [cats, contracts, orgs] = await Promise.all([u.list(categoriesRef), u.list(contractsRef), u.list(organizationsRef)]);
      const orgName = new Map(orgs.filter((o) => o.status === 'active').map((o) => [o.id, o.name]));
      const categories = cats.filter((c) => c.active && c.id !== DEFAULT_CATEGORY_ID).map((c) => ({ id: c.id, label: c.label, description: c.description }));
      // Catégorie proposée par défaut : la première qui ne demande aucun paiement avant consommation.
      const free = cats.find((c) => c.active && c.id !== DEFAULT_CATEGORY_ID && !c.payConsultation && !c.payLab && !c.payMedication && !(c.payCare ?? c.payMedication));
      return {
        categories,
        defaultCategoryId: free?.id ?? categories[0]?.id ?? '',
        contracts: contracts.filter((c) => c.status === 'active' && orgName.has(c.organizationId)).map((c) => ({ id: c.id, label: c.label, organization: orgName.get(c.organizationId) ?? '', validFrom: c.validFrom, validTo: c.validTo })),
      };
    });
  },

  async request(input: { patientId: string; reason: string }): Promise<SocialCase> {
    if (referenceFromApi()) return casesApi.request(input);   // le serveur applique les règles et vérifie les droits
    assertPermission(P.request);
    return runUnit(async (u) => {
      const all = await u.list(socialCasesRef);
      const patient = await u.get(patientsRef, input.patientId);
      const problem = validateRequest(all, input, dayOf(u.now));
      if (problem) return refuse(problem);
      if (!patient) return refuse('patientRequired');
      const row: SocialCase = {
        id: `sc-${globalThis.crypto.randomUUID().slice(0, 8)}`, number: nextNumber(all, u.now.getFullYear()), patientId: patient.id, patientName: patient.fullName,
        status: 'requested', requestedAt: u.now.toISOString(), requestedBy: u.ctx.actor.name, reason: input.reason.trim(), events: [],
      };
      row.events.push(event(u, 'requested', row.reason));
      return u.insert(socialCasesRef, row, { action: 'social-case:request' });
    });
  },

  async startInvestigation(id: string): Promise<SocialCase> {
    if (referenceFromApi()) return casesApi.startInvestigation(id);   // le serveur applique les règles et vérifie les droits
    assertPermission(P.investigate);
    return runUnit(async (u) => {
      const c = await load(u, id);
      if (c.status !== 'requested') return refuse('badStatus');
      return u.update(socialCasesRef, id, (r) => ({ ...r, status: 'investigating', investigator: u.ctx.actor.name, events: [...r.events, event(u, 'investigationStarted')] }), { action: 'social-case:investigate' });
    });
  },

  async saveInvestigation(id: string, input: Investigation): Promise<SocialCase> {
    if (referenceFromApi()) return casesApi.saveInvestigation(id, input);   // le serveur applique les règles et vérifie les droits
    assertPermission(P.investigate);
    return runUnit(async (u) => {
      const c = await load(u, id);
      if (c.status !== 'investigating') return refuse('badStatus');
      const investigation = cleanInvestigation(input);
      return u.update(socialCasesRef, id, (r) => ({ ...r, investigation, events: [...r.events, event(u, 'investigationSaved')] }), { action: 'social-case:investigation' });
    });
  },

  /**
   * Décision. Un accord, en UNE transaction : enregistre la couverture « fonds social » (validée, tracée), passe le patient dans la catégorie accordée
   * et garde l'ancienne catégorie pour la rétablir à la clôture. Tout ou rien.
   */
  async decide(id: string, input: DecisionInput): Promise<SocialCase> {
    if (referenceFromApi()) return casesApi.decide(id, input);   // le serveur applique les règles et vérifie les droits
    assertPermission(P.decide);
    return runUnit(async (u) => {
      const [c, all] = [await load(u, id), await u.list(socialCasesRef)];
      const today = dayOf(u.now);
      const problem = validateDecision(c, all, input, today);
      if (problem) return refuse(problem);
      const note = input.note.trim();
      if (input.outcome === 'rejected') {
        return u.update(socialCasesRef, id, (r) => ({ ...r, status: 'rejected', decision: { at: u.now.toISOString(), by: u.ctx.actor.name, outcome: 'rejected', note }, events: [...r.events, event(u, 'rejected', note)] }), { action: 'social-case:reject', reason: note });
      }
      const [contract, category, patient] = [await u.get(contractsRef, input.contractId!), await u.get(categoriesRef, input.categoryId!), await u.get(patientsRef, c.patientId)];
      if (!contract || contract.status !== 'active') return refuse('contractRequired');
      if (!category || !category.active) return refuse('categoryRequired');
      if (!patient) return refuse('patientRequired');
      const coverageId = `cov-${c.id}`;
      const coverage: PatientCoverage = {
        id: coverageId, patientId: c.patientId, organizationId: contract.organizationId, contractId: contract.id, kind: 'insurance',
        policyNumber: c.number, cardNumber: '', memberNumber: '', coverageType: 'social', validFrom: input.validFrom!, validTo: input.validTo!, status: 'validated',
        beneficiaryIds: [], documents: [], priority: 0,
        history: [{ at: u.now.toISOString(), by: u.ctx.actor.name, status: 'validated', note: `Cas social ${c.number}` }],
      };
      await u.put(coveragesRef, coverage, { action: 'social-case:coverage' });
      const previousCategoryId = patient.categoryId ?? DEFAULT_CATEGORY_ID;
      await u.update(patientsRef, patient.id, (p) => ({ ...p, categoryId: category.id }), { action: 'social-case:category' });
      return u.update(socialCasesRef, id, (r) => ({
        ...r, status: 'approved',
        decision: { at: u.now.toISOString(), by: u.ctx.actor.name, outcome: 'approved', note, categoryId: category.id, previousCategoryId, contractId: contract.id, coverageId, validFrom: input.validFrom!, validTo: input.validTo! },
        events: [...r.events, event(u, 'approved', note)],
      }), { action: 'social-case:approve', reason: note || undefined });
    });
  },

  /**
   * Clôture (fin de la période, retrait de la prise en charge ou abandon de la demande). Pour un accord : la couverture est arrêtée à la date du jour
   * et la catégorie d'origine est rétablie, sauf si quelqu'un a changé la catégorie du patient entre-temps (on ne l'écrase pas).
   */
  async close(id: string, reason: string): Promise<SocialCase> {
    if (referenceFromApi()) return casesApi.close(id, reason);   // le serveur applique les règles et vérifie les droits
    assertPermission(P.decide);
    return runUnit(async (u) => {
      const c = await load(u, id);
      const problem = validateClose(c, reason);
      if (problem) return refuse(problem);
      const text = reason.trim();
      const today = dayOf(u.now);
      const d = c.decision;
      if (c.status === 'approved' && d?.coverageId) {
        await u.update(coveragesRef, d.coverageId, (cov) => ({
          ...cov, status: 'suspended' as const, validTo: cov.validTo > today ? today : cov.validTo,
          history: [...cov.history, { at: u.now.toISOString(), by: u.ctx.actor.name, status: 'suspended' as const, note: `Cas social ${c.number} clôturé : ${text}` }],
        }), { action: 'social-case:coverage-end', reason: text });
        const patient = await u.get(patientsRef, c.patientId);
        if (patient && patient.categoryId === d.categoryId) await u.update(patientsRef, patient.id, (p) => ({ ...p, categoryId: d.previousCategoryId ?? DEFAULT_CATEGORY_ID }), { action: 'social-case:category-restore', reason: text });
      }
      return u.update(socialCasesRef, id, (r) => ({ ...r, status: 'closed', closure: { at: u.now.toISOString(), by: u.ctx.actor.name, reason: text }, events: [...r.events, event(u, 'closed', text)] }), { action: 'social-case:close', reason: text });
    });
  },
};
