/**
 * Cas sociaux (règles pures, sans stockage ni interface). Parcours : demande → enquête sociale → décision (accord ou refus) → clôture.
 * Un accord attribue au patient, pour une période, une catégorie de patient (obligations de paiement) et une couverture « fonds social »
 * prise en charge par le moteur d'assurance existant : la facturation n'a aucune règle propre aux cas sociaux.
 */
export type CaseStatus = 'requested' | 'investigating' | 'approved' | 'rejected' | 'closed';
export type EventKind = 'requested' | 'investigationStarted' | 'investigationSaved' | 'approved' | 'rejected' | 'closed';
export type Recommendation = '' | 'grant' | 'refuse';

export interface CaseEvent { at: string; by: string; kind: EventKind; note?: string }

/** Enquête sociale : champs volontairement génériques (texte libre), utilisables pour tout type de cas social. */
export interface Investigation {
  household: string;
  income: string;
  dependents: number | null;
  housing: string;
  observations: string;
  recommendation: Recommendation;
}

export interface Decision {
  at: string;
  by: string;
  outcome: 'approved' | 'rejected';
  note: string;
  /** Accord seulement. */
  categoryId?: string;
  previousCategoryId?: string;
  contractId?: string;
  coverageId?: string;
  validFrom?: string;
  validTo?: string;
}

export interface SocialCase {
  id: string;
  number: string;
  patientId: string;
  /** Nom du patient au moment de la demande (l'historique reste lisible même si le dossier change). */
  patientName: string;
  status: CaseStatus;
  requestedAt: string;
  requestedBy: string;
  reason: string;
  investigator?: string;
  investigation?: Investigation;
  decision?: Decision;
  closure?: { at: string; by: string; reason: string };
  events: CaseEvent[];
}

export type CaseProblem =
  | 'reasonShort' | 'patientRequired' | 'caseOpen' | 'investigationRequired' | 'recommendationRequired' | 'noteRequired'
  | 'categoryRequired' | 'contractRequired' | 'periodInvalid' | 'periodPast' | 'alreadyCovered' | 'badStatus' | 'closeReasonRequired';

export const MIN_REASON = 10;
export const EMPTY_INVESTIGATION: Investigation = { household: '', income: '', dependents: null, housing: '', observations: '', recommendation: '' };

const clean = (v: string): string => v.replace(/\s+/g, ' ').trim();

export function nextNumber(existing: readonly SocialCase[], year: number): string {
  const prefix = `CS-${year}-`;
  const last = existing.filter((c) => c.number.startsWith(prefix)).map((c) => Number(c.number.slice(prefix.length))).filter(Number.isFinite).reduce((m, n) => Math.max(m, n), 0);
  return `${prefix}${String(last + 1).padStart(4, '0')}`;
}

/** Accord encore en cours à `today` (non clôturé et période non terminée). */
export const isRunning = (c: SocialCase, today: string): boolean => c.status === 'approved' && (c.decision?.validTo ?? '') >= today;
/** Accord dont la période est terminée mais qui n'est pas encore clôturé : la clôture rétablit la catégorie du patient. */
export const isExpired = (c: SocialCase, today: string): boolean => c.status === 'approved' && (c.decision?.validTo ?? '') < today;
export const isOpen = (c: SocialCase, today: string): boolean => c.status === 'requested' || c.status === 'investigating' || isRunning(c, today);

export function validateRequest(existing: readonly SocialCase[], input: { patientId: string; reason: string }, today: string): CaseProblem | null {
  if (input.patientId.trim() === '') return 'patientRequired';
  if (clean(input.reason).length < MIN_REASON) return 'reasonShort';
  if (existing.some((c) => c.patientId === input.patientId && isOpen(c, today))) return 'caseOpen';
  return null;
}

export function cleanInvestigation(i: Investigation): Investigation {
  return {
    household: clean(i.household), income: clean(i.income), housing: clean(i.housing), observations: i.observations.trim(),
    dependents: i.dependents !== null && Number.isFinite(i.dependents) && i.dependents >= 0 ? Math.floor(i.dependents) : null,
    recommendation: i.recommendation,
  };
}

export interface DecisionInput { outcome: 'approved' | 'rejected'; note: string; categoryId?: string; contractId?: string; validFrom?: string; validTo?: string }

export function validateDecision(c: SocialCase, all: readonly SocialCase[], input: DecisionInput, today: string): CaseProblem | null {
  if (c.status !== 'investigating') return 'badStatus';
  if (!c.investigation || c.investigation.recommendation === '') return c.investigation ? 'recommendationRequired' : 'investigationRequired';
  if (clean(input.note).length === 0 && input.outcome === 'rejected') return 'noteRequired';
  if (input.outcome === 'rejected') return null;
  if (!input.categoryId) return 'categoryRequired';
  if (!input.contractId) return 'contractRequired';
  const from = input.validFrom ?? '';
  const to = input.validTo ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return 'periodInvalid';
  if (to < today) return 'periodPast';
  if (all.some((x) => x.id !== c.id && x.patientId === c.patientId && isRunning(x, today))) return 'alreadyCovered';
  return null;
}

export function validateClose(c: SocialCase, reason: string): CaseProblem | null {
  if (c.status === 'closed' || c.status === 'rejected') return 'badStatus';
  return clean(reason).length === 0 ? 'closeReasonRequired' : null;
}

export const STATUS_ORDER: readonly CaseStatus[] = ['requested', 'investigating', 'approved', 'rejected', 'closed'];

/** Texte interrogé par la recherche de la liste. */
export const searchText = (c: SocialCase): string => `${c.number} ${c.patientName} ${c.reason}`;
