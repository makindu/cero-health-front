import { healthClient } from '@/core/api';
import type { CaseSummary, Covered } from './case-report';
import type { CaseEvent, CaseStatus, DecisionInput, EventKind, Investigation, Recommendation, SocialCase } from './case-rules';

/**
 * Cas sociaux sur l'API réelle : le serveur applique les mêmes règles que le mode local (parcours, période, une prise en charge à la fois)
 * et crée lui-même la couverture « fonds social » et le changement de catégorie du patient.
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

const KINDS: Record<string, EventKind> = {
  requested: 'requested', investigation_started: 'investigationStarted', investigation_saved: 'investigationSaved', approved: 'approved', rejected: 'rejected', closed: 'closed',
};
const STATUSES: readonly CaseStatus[] = ['requested', 'investigating', 'approved', 'rejected', 'closed'];

export function eventFromApi(r: Row): CaseEvent {
  return { at: text(r.at), by: text(r.by), kind: KINDS[text(r.kind)] ?? 'requested', ...(text(r.note) ? { note: text(r.note) } : {}) };
}

export function caseFromApi(r: Row): SocialCase {
  const inv = r.investigation as Row | null | undefined;
  const dec = r.decision as Row | null | undefined;
  const clo = r.closure as Row | null | undefined;
  const status = text(r.status) as CaseStatus;
  const c: SocialCase = {
    id: text(r.id), number: text(r.number), patientId: text(r.patient_id), patientName: text(r.patient_name),
    status: STATUSES.includes(status) ? status : 'requested',
    requestedAt: text(r.requested_at), requestedBy: text(r.requested_by), reason: text(r.reason),
    events: rows(r.events).map(eventFromApi),
  };
  if (text(r.investigator)) c.investigator = text(r.investigator);
  if (inv) {
    const dep = inv.dependents;
    c.investigation = {
      household: text(inv.household), income: text(inv.income), housing: text(inv.housing), observations: text(inv.observations),
      dependents: dep === null || dep === undefined || !Number.isFinite(Number(dep)) ? null : Number(dep),
      recommendation: (text(inv.recommendation) === 'grant' || text(inv.recommendation) === 'refuse' ? text(inv.recommendation) : '') as Recommendation,
    };
  }
  if (dec) {
    c.decision = {
      at: text(dec.at), by: text(dec.by), outcome: text(dec.outcome) === 'approved' ? 'approved' : 'rejected', note: text(dec.note),
      ...(text(dec.category_code) ? { categoryId: text(dec.category_code) } : {}),
      ...(text(dec.previous_category_code) ? { previousCategoryId: text(dec.previous_category_code) } : {}),
      ...(text(dec.contract_id) ? { contractId: text(dec.contract_id) } : {}),
      ...(text(dec.coverage_id) ? { coverageId: text(dec.coverage_id) } : {}),
      ...(text(dec.valid_from) ? { validFrom: text(dec.valid_from) } : {}),
      ...(text(dec.valid_to) ? { validTo: text(dec.valid_to) } : {}),
    };
  }
  if (clo) c.closure = { at: text(clo.at), by: text(clo.by), reason: text(clo.reason) };
  return c;
}

export function reportFromApi(d: Row): { summary: CaseSummary; covered: Covered[] } {
  const s = (d.summary ?? {}) as Row;
  const by = (s.by_status ?? {}) as Record<string, unknown>;
  const n = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    summary: {
      byStatus: { requested: n(by.requested), investigating: n(by.investigating), approved: n(by.approved), rejected: n(by.rejected), closed: n(by.closed) },
      running: n(s.running), toClose: n(s.to_close), pending: n(s.pending),
    },
    covered: rows(d.covered).map((c) => ({ currency: text(c.currency), amount: n(c.amount_minor), patients: n(c.patients), lines: n(c.lines) })),
  };
}

const one = async (res: { data: unknown }): Promise<SocialCase> => caseFromApi((res.data ?? {}) as Row);

export const casesApi = {
  list: async (): Promise<SocialCase[]> => rows((await healthClient.get<Row[]>('/social-cases')).data).map(caseFromApi),

  report: async (range: { from: string; to: string } | null) => {
    const res = await healthClient.get<Row>('/social-cases/report', { params: range ? { from: range.from, to: range.to } : {} });
    return reportFromApi((res.data ?? {}) as Row);
  },

  patients: async (): Promise<{ id: string; fullName: string; fileNumber: string }[]> =>
    rows((await healthClient.get<Row[]>('/social-cases/patients')).data).map((p) => ({ id: text(p.id), fullName: text(p.full_name), fileNumber: text(p.file_number) })),

  decisionOptions: async () => {
    const d = ((await healthClient.get<Row>('/social-cases/options')).data ?? {}) as Row;
    return {
      categories: rows(d.categories).map((c) => ({ id: text(c.code), label: text(c.label), description: text(c.description) })),
      defaultCategoryId: text(d.default_category_code),
      contracts: rows(d.contracts).map((k) => ({ id: text(k.id), label: text(k.label), organization: text(k.organization), validFrom: text(k.valid_from), validTo: text(k.valid_to) })),
    };
  },

  request: async (input: { patientId: string; reason: string }): Promise<SocialCase> =>
    one(await healthClient.post('/social-cases', { patient_id: Number(input.patientId), reason: input.reason.trim() })),

  startInvestigation: async (id: string): Promise<SocialCase> => one(await healthClient.post(`/social-cases/${encodeURIComponent(id)}/start`, {})),

  saveInvestigation: async (id: string, i: Investigation): Promise<SocialCase> =>
    one(await healthClient.put(`/social-cases/${encodeURIComponent(id)}/investigation`, {
      household: i.household, income: i.income, housing: i.housing, observations: i.observations, dependents: i.dependents, recommendation: i.recommendation,
    })),

  decide: async (id: string, input: DecisionInput): Promise<SocialCase> =>
    one(await healthClient.post(`/social-cases/${encodeURIComponent(id)}/decision`, input.outcome === 'rejected'
      ? { outcome: 'rejected', note: input.note }
      : { outcome: 'approved', note: input.note, category_code: input.categoryId, contract_id: Number(input.contractId), valid_from: input.validFrom, valid_to: input.validTo })),

  close: async (id: string, reason: string): Promise<SocialCase> => one(await healthClient.post(`/social-cases/${encodeURIComponent(id)}/close`, { reason })),
};
