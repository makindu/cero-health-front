import {
  authorizeCredit, balances, buildInvoice, buildPayment, buildRefund, buildRejection, buildReversal, buildSettlement, BillingError,
  cancelInvoice, deriveStatus, nextInvoiceNumber, toInvoiceLine, type Balances, type Invoice, type InvoiceStatus, type LedgerEntry, type PaymentMethod,
} from '@/core/billing/invoice';
import { allocateGroupPayment, unpaidDues, type GroupShare } from '@/core/billing/group-payment';
import { organizationDues, validateAllocations, type Allocation } from '@/core/billing/org-settlement';
import { buildExemption, buildFeePayment, feeStatus, type FeePayment, type FeeStatus, type ValidityConfig, type ValidityMode, addCalendarMonths } from '@/core/billing/validity';
import type { Unit } from '@/core/local/unit-of-work';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { money } from '@/core/money/money';
import { priceLines } from '@/core/pricing/engine';
import { emptyUsage, type ServiceCategory, type CatalogItem, type Contract, type CoverageBundle, type Organization, type PatientCoverage, type PricingContext, type PricingResult, type Subscription, type UsageDelta, type ValidationStatus } from '@/core/pricing/types';
import { applyUsage } from '@/core/pricing/engine';
import { labelKey } from '../catalog/catalog-rules';
import { ageGroupOf, priceItemFor, type AgeGroup, type PriceRule } from '../tariffs/price-grid';
import { BusinessRuleError } from '../_shared/business-error';
import { financeWatch, type FinanceWatch } from './finance-watch';
import {
  authorizationsRef, catalogRef, contractsRef, coveragesRef, feeConfigRef, feePaymentsRef, invoicesRef, ledgerRef, organizationsRef, priceRulesRef, subscriptionsRef,
  type AuthorizationGrant, type FeeConfigDoc,
} from './collections';

/** Codes de prestation dont le paiement ouvre la période de validité des frais de consultation (générale ou spécialisée). */
export const CONSULTATION_FEE_CODES: readonly string[] = ['CONS-GEN', 'CONS-SPE'];

export interface PatientRef { id: string; fullName: string; mergedInto?: string; status?: string; categoryId?: string; birthDate?: string }

/** Trace d'une opération de caisse, enregistrée sur l'écriture du grand livre. */
export interface CashTrace { fundId: string; tenderCurrency: string; tenderMinor: number }
/** Caisses (facultatif : absent = pas de caisse, comme dans les tests purs). Toute opération d'argent y écrit dans la même transaction. */
export interface TreasuryPort {
  receive: (u: Unit, i: { currency: string; amount: number; method: PaymentMethod; fundId?: string; tenderCurrency?: string; motif: string; day: string }) => Promise<CashTrace>;
  payOut: (u: Unit, i: { currency: string; amount: number; method: PaymentMethod; fundId?: string; motif: string; day: string }) => Promise<CashTrace>;
  undo: (u: Unit, original: LedgerEntry, motif: string, day: string) => Promise<void>;
}

export interface FinanceDeps {
  run: <R>(fn: (unit: Unit) => Promise<R>) => Promise<R>;
  require: (permission: string) => void;
  patient: (unit: Unit, id: string) => Promise<PatientRef | undefined>;
  newId: (prefix: string) => string;
  /** Jour civil de l'établissement (AAAA-MM-JJ) pour un instant donné. */
  day: (now: Date) => string;
  /** Rattachement des prestations aux unités de la structure (facultatif) : l'unité est enregistrée sur chaque ligne facturée. */
  unitFor?: (u: Unit) => Promise<(target: { itemCode: string; category: string }) => string | undefined>;
  treasury?: TreasuryPort;
}

export interface PriceRequest {
  patientId: string;
  lines: { itemId: string; quantity: number }[];
  primaryCoverageId?: string;
  secondaryCoverageId?: string;
  episodeId?: string;
  /** Tarif privé imposé (exception) : exige la permission d'autorisation et est tracé dans la justification. */
  forcePrivate?: boolean;
  /** Prestation d'origine de chaque ligne (anti double facturation), même ordre que `lines`. */
  sources?: ({ module: string; ref: string } | undefined)[];
  /**
   * Réduction commerciale en points de base appliquée au tarif PRIVÉ unitaire (arrondi demi vers le haut). Le droit et le motif sont
   * contrôlés par le service appelant ; une tarification négociée par un contrat reste prioritaire sur cette réduction.
   */
  unitDiscountBp?: number;
}

export interface PricePreview {
  date: string;
  items: CatalogItem[];
  results: PricingResult[];
  usage: UsageDelta;
  coverages: CoverageBundle[];
  subscription?: Subscription;
  feeStatus: FeeStatus;
  totals: Invoice['totals'];
  needsAuthorization: boolean;
}

export interface InvoiceView {
  invoice: Invoice;
  status: InvoiceStatus;
  balances: Balances;
  ledger: LedgerEntry[];
}

const MONEY_PARAMS = new Set(['due', 'paid']);

/** Convertit une erreur du domaine de facturation en refus métier traduisible (clé `business.billing.<code>`). */
function wrap<R>(fn: () => R): R {
  try {
    return fn();
  } catch (e) {
    if (e instanceof BillingError) {
      const params = Object.fromEntries(Object.entries(e.params).map(([k, v]) => [k, MONEY_PARAMS.has(k) && typeof v === 'number' ? (v / 100).toFixed(2) : v]));
      throw new BusinessRuleError(`billing.${e.code}`, params, ['duplicatePayment', 'alreadyInvoiced', 'alreadyReversed', 'hasPayments', 'hasSettlements'].includes(e.code) ? 'conflict' : 'validation');
    }
    throw e;
  }
}
const refuse = (code: string, params: Record<string, string | number> = {}, kind: 'validation' | 'conflict' = 'validation'): never => {
  throw new BusinessRuleError(`billing.${code}`, params, kind);
};

export function createFinanceService(deps: FinanceDeps) {
  const today = (u: Unit) => deps.day(u.now);

  async function feeHistory(u: Unit): Promise<ValidityConfig[]> {
    return (await u.get(feeConfigRef, 'config'))?.history ?? [];
  }

  async function bundlesFor(u: Unit, patientId: string): Promise<CoverageBundle[]> {
    const [covs, orgs, ctrs] = await Promise.all([u.list(coveragesRef), u.list(organizationsRef), u.list(contractsRef)]);
    const out: CoverageBundle[] = [];
    for (const coverage of covs) {
      if (coverage.patientId !== patientId && !coverage.beneficiaryIds.includes(patientId)) continue;
      const organization = orgs.find((o) => o.id === coverage.organizationId);
      const contract = ctrs.find((c) => c.id === coverage.contractId);
      if (organization && contract) out.push({ coverage, organization, contract });
    }
    return out;
  }

  async function usageFor(u: Unit, patientId: string, episodeId?: string): Promise<ReturnType<typeof emptyUsage>> {
    let usage = emptyUsage();
    if (!episodeId) return usage;
    for (const inv of await u.list(invoicesRef)) {
      if (inv.patientId !== patientId || inv.episodeId !== episodeId || inv.cancellation || !inv.usage) continue;
      usage = applyUsage(usage, inv.usage);
    }
    return usage;
  }

  async function priceInside(u: Unit, req: PriceRequest): Promise<PricePreview & { patient: PatientRef; currency: string }> {
    const patient = await deps.patient(u, req.patientId);
    if (!patient) refuse('patientNotFound');
    if (patient!.mergedInto) refuse('patientMerged');
    if (req.lines.length === 0) refuse('invoiceEmpty');
    if (req.forcePrivate) deps.require(P.insurance.authorize);
    const catalog = await u.list(catalogRef);
    const listed = req.lines.map((l) => {
      const item = catalog.find((c) => c.id === l.itemId);
      if (!item) refuse('itemNotFound', { item: l.itemId });
      if (!item!.active) refuse('itemInactive', { item: item!.label });
      if (!(l.quantity > 0) || !Number.isInteger(l.quantity)) refuse('quantityInvalid');
      const bp = req.unitDiscountBp ?? 0;
      if (!Number.isInteger(bp) || bp < 0 || bp > 10000) refuse('discountInvalid');
      return (bp > 0 ? { ...item!, price: money(Math.floor((item!.price.minor * (10000 - bp) + 5000) / 10000), item!.price.currency) } : item) as CatalogItem;
    });
    const currency = listed[0]!.price.currency;
    if (listed.some((i) => i.price.currency !== currency)) refuse('currencyMismatch');
    const date = today(u);
    // Grille de tarifs : prix selon la catégorie du patient, son âge et la date ; sans règle applicable, le prix du catalogue reste valable.
    const priceRules = await u.list(priceRulesRef);
    const priceCtx = { date, categoryId: patient!.categoryId, age: ageGroupOf(patient!.birthDate, date) };
    const items = listed.map((i) => priceItemFor(i, priceRules, priceCtx).item);
    const coverages = await bundlesFor(u, req.patientId);
    for (const id of [req.primaryCoverageId, req.secondaryCoverageId]) {
      if (id && !coverages.some((c) => c.coverage.id === id)) refuse('coverageNotFound');
    }
    if (req.primaryCoverageId && req.primaryCoverageId === req.secondaryCoverageId) refuse('coverageSame');
    const subscription = (await u.list(subscriptionsRef)).find((s) => s.patientIds.includes(req.patientId) && s.status === 'active');
    const grants = (await u.list(authorizationsRef)).filter((g) => g.patientId === req.patientId).map((g) => `${g.coverageId}|${g.itemCode}`);
    const ctx: PricingContext = {
      date, patientId: req.patientId, currency, coverages, primaryCoverageId: req.primaryCoverageId, secondaryCoverageId: req.secondaryCoverageId,
      subscription, usage: await usageFor(u, req.patientId, req.episodeId), grantedAuthorizations: grants, forcePrivate: req.forcePrivate,
    };
    const { results, usage } = priceLines(req.lines.map((l, i) => ({ item: items[i]!, quantity: l.quantity })), ctx);
    const startUsage = ctx.usage;
    const delta: UsageDelta = { coverageSpent: {}, franchiseUsed: {}, quotaUsed: {}, freeConsultationsUsed: {} };
    for (const key of Object.keys(delta) as (keyof UsageDelta)[]) {
      for (const [k, v] of Object.entries(usage[key])) {
        const diff = v - (startUsage[key][k] ?? 0);
        if (diff !== 0) delta[key][k] = diff;
      }
    }
    const totals = results.reduce<Invoice['totals']>((t, r) => ({
      reference: t.reference + r.reference.minor, billable: t.billable + r.billable.minor, discount: t.discount + r.discount.minor,
      insurer: t.insurer + r.insurerShares.reduce((s, x) => s + x.amount.minor, 0), subscription: t.subscription + r.subscriptionShare.minor, patient: t.patient + r.patientShare.minor,
    }), { reference: 0, billable: 0, discount: 0, insurer: 0, subscription: 0, patient: 0 });
    const fees = await u.list(feePaymentsRef);
    return {
      date, items, results, usage: delta, coverages, subscription, feeStatus: feeStatus(fees, req.patientId, date), totals,
      needsAuthorization: results.some((r) => r.needsAuthorization), patient: patient!, currency,
    };
  }

  const isFeeItem = (item: CatalogItem) => item.category === 'consultation' && CONSULTATION_FEE_CODES.includes(item.code);

  /** Accorde ou retire la validité des frais selon le solde patient de la facture (appelé après tout changement du grand livre). */
  async function syncFee(u: Unit, invoice: Invoice, ledger: LedgerEntry[]): Promise<void> {
    if (!invoice.lines.some((l) => CONSULTATION_FEE_CODES.includes(l.itemCode) && l.category === 'consultation')) return;
    const fees = await u.list(feePaymentsRef);
    const mine = fees.find((f) => f.invoiceId === invoice.id && f.source === 'payment');
    const settled = !invoice.cancellation && balances(invoice, ledger).patientBalance <= 0;
    if (settled && !mine) {
      await u.insert(feePaymentsRef, buildFeePayment({ id: `fee-${invoice.id}`, patientId: invoice.patientId, paidDay: today(u), history: await feeHistory(u), invoiceId: invoice.id }), { action: 'fee:grant' });
    } else if (!settled && mine && !mine.voided) {
      await u.update(feePaymentsRef, mine.id, (f) => ({ ...f, voided: true }), { action: 'fee:void' });
    }
  }

  async function loadInvoice(u: Unit, id: string): Promise<{ invoice: Invoice; ledger: LedgerEntry[] }> {
    const invoice = await u.get(invoicesRef, id);
    if (!invoice) refuse('invoiceNotFound');
    const ledger = (await u.list(ledgerRef)).filter((e) => e.invoiceId === id);
    return { invoice: invoice!, ledger };
  }

  const view = (invoice: Invoice, all: LedgerEntry[]): InvoiceView => {
    const ledger = all.filter((e) => e.invoiceId === invoice.id).sort((a, b) => a.at.localeCompare(b.at));
    return { invoice, status: deriveStatus(invoice, ledger), balances: balances(invoice, ledger), ledger };
  };

  /** Création de facture SANS contrôle de permission : réservée aux services qui l'appellent après leur propre contrôle (ex. demande d'examen). */
  async function createInvoiceIn(u: Unit, req: PriceRequest): Promise<InvoiceView> {
    const priced = await priceInside(u, req);
    priced.items.forEach((item) => {
      if (isFeeItem(item) && priced.feeStatus.state === 'valid') refuse('feeStillValid', { until: priced.feeStatus.validUntil ?? '' }, 'conflict');
    });
    const existing = await u.list(invoicesRef);
    const unitOf = deps.unitFor ? await deps.unitFor(u) : undefined;
    const lines = priced.results.map((r, i) => {
      const line = toInvoiceLine(r, priced.items[i]!, deps.newId('line'), req.sources?.[i]);
      const unitId = unitOf?.({ itemCode: line.itemCode, category: line.category });
      return unitId ? { ...line, unitId } : line;
    });
    const invoice = wrap(() => buildInvoice({
      id: deps.newId('inv'), number: nextInvoiceNumber(existing, Number(priced.date.slice(0, 4))), patientId: req.patientId, patientName: priced.patient.fullName,
      currency: priced.currency, lines, now: u.now.toISOString(), actor: u.ctx.actor.name, episodeId: req.episodeId, usage: priced.usage, existing,
    }));
    await u.insert(invoicesRef, invoice, { action: 'invoice:create' });
    await syncFee(u, invoice, []);
    return view(invoice, []);
  }

  async function cancelIn(u: Unit, input: { invoiceId: string; reason: string }): Promise<InvoiceView> {
    const { invoice, ledger } = await loadInvoice(u, input.invoiceId);
    const next = wrap(() => cancelInvoice(invoice, ledger, input.reason, u.ctx.actor.name, u.now.toISOString()));
    await u.update(invoicesRef, invoice.id, () => next, { action: 'invoice:cancel', reason: input.reason });
    await syncFee(u, next, ledger);
    return view(next, ledger);
  }

  async function stateIn(u: Unit, invoiceId: string): Promise<InvoiceView | undefined> {
    const invoice = await u.get(invoicesRef, invoiceId);
    if (!invoice) return undefined;
    return view(invoice, (await u.list(ledgerRef)).filter((e) => e.invoiceId === invoiceId));
  }

  async function patientInvoicesIn(u: Unit, patientId: string): Promise<InvoiceView[]> {
    const [all, ledger] = await Promise.all([u.list(invoicesRef), u.list(ledgerRef)]);
    return all.filter((i) => i.patientId === patientId).map((i) => view(i, ledger));
  }

  return {
    /** Opérations à l'intérieur d'une unité de travail déjà ouverte (atomicité avec d'autres collections). Pas de contrôle de permission ici. */
    inUnit: { createInvoice: createInvoiceIn, cancelInvoice: cancelIn, invoiceState: stateIn, patientInvoices: patientInvoicesIn },

    /** Aperçu du prix : lecture seule, aucun enregistrement de facture. */
    preview: (req: PriceRequest): Promise<PricePreview> => deps.run(async (u) => {
      const { patient: _p, currency: _c, ...rest } = await priceInside(u, req);
      void _p; void _c;
      return rest;
    }),

    createInvoice: (req: PriceRequest): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.create);
      return createInvoiceIn(u, req);
    }),

    recordPayment: (input: { invoiceId: string; amount: number; method: PaymentMethod; reference?: string; submissionId: string; fundId?: string; tenderCurrency?: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.pay);
      const { invoice, ledger } = await loadInvoice(u, input.invoiceId);
      // Le même identifiant de soumission ne produit qu'UN paiement (double clic, rechargement).
      const all = await u.list(ledgerRef);
      const built = wrap(() => buildPayment({ id: `pay-${input.submissionId}`, invoice, ledger: all, amount: input.amount, method: input.method, reference: input.reference, cashier: u.ctx.actor.name, now: u.now.toISOString() }));
      const trace = await deps.treasury?.receive(u, { currency: invoice.currency, amount: input.amount, method: input.method, fundId: input.fundId, tenderCurrency: input.tenderCurrency, motif: `Encaissement facture ${invoice.number}`, day: today(u) });
      const entry = trace ? { ...built, ...trace } : built;
      await u.insert(ledgerRef, entry, { action: 'payment:record' });
      const next = [...ledger, entry];
      await syncFee(u, invoice, next);
      return view(invoice, next);
    }),

    /** Dettes patient de toutes ses factures impayées, vues comme UN solde (ordre : la plus ancienne d'abord). */
    unpaidSummary: (patientId: string) => deps.run(async (u) => {
      const [all, ledger] = await Promise.all([u.list(invoicesRef), u.list(ledgerRef)]);
      const mine = all.filter((i) => i.patientId === patientId);
      const dues = unpaidDues(mine, ledger);
      return { dues, total: dues.reduce((sum, d) => sum + d.due, 0), currency: mine[0]?.currency ?? '' };
    }),

    /**
     * Règlement groupé : un seul montant, réparti entre les factures impayées du patient. Chaque facture reçoit SA propre écriture
     * de paiement (reçu, solde, statut et droits de consultation se calculent facture par facture) ; les écritures partagent `groupId`.
     */
    recordGroupPayment: (input: { patientId: string; amount: number; method: PaymentMethod; reference?: string; submissionId: string; fundId?: string; tenderCurrency?: string }): Promise<{ groupId: string; shares: GroupShare[]; views: InvoiceView[] }> => deps.run(async (u) => {
      deps.require(P.billing.pay);
      const groupId = `grp-${input.submissionId}`;
      const [invoices, all] = await Promise.all([u.list(invoicesRef), u.list(ledgerRef)]);
      if (all.some((e) => e.groupId === groupId)) throw new BusinessRuleError('billing.duplicatePayment', {}, 'conflict');
      const mine = invoices.filter((i) => i.patientId === input.patientId);
      const shares = wrap(() => allocateGroupPayment(unpaidDues(mine, all), input.amount));
      let ledger = all;
      const views: InvoiceView[] = [];
      let n = 0;
      // Une seule opération de caisse pour tout le règlement ; chaque écriture garde la part de caisse correspondant à sa facture.
      const currency = mine.find((i) => i.id === shares[0]?.invoiceId)?.currency ?? '';
      const total = shares.reduce((s, x) => s + x.amount, 0);
      const group = shares.length > 0 ? await deps.treasury?.receive(u, { currency, amount: total, method: input.method, fundId: input.fundId, tenderCurrency: input.tenderCurrency, motif: `Encaissement groupé (${shares.length} facture${shares.length > 1 ? 's' : ''})`, day: today(u) }) : undefined;
      for (const share of shares) {
        const invoice = mine.find((i) => i.id === share.invoiceId)!;
        const current = ledger;
        const part = group ? { fundId: group.fundId, tenderCurrency: group.tenderCurrency, tenderMinor: Math.round((group.tenderMinor * share.amount) / total) } : {};
        const entry = { ...part, ...wrap(() => buildPayment({ id: `pay-${input.submissionId}-${n}`, invoice, ledger: current, amount: share.amount, method: input.method, reference: input.reference, cashier: u.ctx.actor.name, now: u.now.toISOString() })), groupId };
        n += 1;
        await u.insert(ledgerRef, entry, { action: 'payment:record' });
        ledger = [...ledger, entry];
        await syncFee(u, invoice, ledger.filter((e) => e.invoiceId === invoice.id));
        views.push(view(invoice, ledger));
      }
      return { groupId, shares, views };
    }),

    reversePayment: (input: { entryId: string; reason: string; submissionId: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.reverse);
      const original = await u.get(ledgerRef, input.entryId);
      if (!original) refuse('entryNotFound');
      const { invoice, ledger } = await loadInvoice(u, original!.invoiceId);
      const entry = wrap(() => buildReversal({ id: `rev-${input.submissionId}`, original: original!, ledger, reason: input.reason, cashier: u.ctx.actor.name, now: u.now.toISOString() }));
      await deps.treasury?.undo(u, original!, `Contrepassation : ${input.reason.trim()}`, today(u));
      await u.insert(ledgerRef, entry, { action: 'payment:reverse', reason: input.reason });
      const next = [...ledger, entry];
      await syncFee(u, invoice, next);
      return view(invoice, next);
    }),

    refund: (input: { invoiceId: string; amount: number; method: PaymentMethod; reason: string; submissionId: string; fundId?: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.refund);
      const { invoice, ledger } = await loadInvoice(u, input.invoiceId);
      const built = wrap(() => buildRefund({ id: `ref-${input.submissionId}`, invoice, ledger, amount: input.amount, method: input.method, reason: input.reason, cashier: u.ctx.actor.name, now: u.now.toISOString() }));
      const trace = await deps.treasury?.payOut(u, { currency: invoice.currency, amount: input.amount, method: input.method, fundId: input.fundId, motif: `Remboursement facture ${invoice.number}`, day: today(u) });
      const entry = trace ? { ...built, ...trace } : built;
      await u.insert(ledgerRef, entry, { action: 'payment:refund', reason: input.reason });
      const next = [...ledger, entry];
      await syncFee(u, invoice, next);
      return view(invoice, next);
    }),

    cancelInvoice: (input: { invoiceId: string; reason: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.cancel);
      return cancelIn(u, input);
    }),

    authorizeCredit: (input: { invoiceId: string; reason: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.credit);
      const { invoice, ledger } = await loadInvoice(u, input.invoiceId);
      const next = wrap(() => authorizeCredit(invoice, ledger, input.reason, u.ctx.actor.name, u.now.toISOString()));
      await u.update(invoicesRef, invoice.id, () => next, { action: 'invoice:credit', reason: input.reason });
      return view(next, ledger);
    }),

    settleOrganization: (input: { invoiceId: string; organizationId: string; amount: number; method: PaymentMethod; reference?: string; submissionId: string; fundId?: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.settle);
      const { invoice, ledger } = await loadInvoice(u, input.invoiceId);
      const built = wrap(() => buildSettlement({ id: `set-${input.submissionId}`, invoice, ledger, organizationId: input.organizationId, amount: input.amount, method: input.method, reference: input.reference, cashier: u.ctx.actor.name, now: u.now.toISOString() }));
      const trace = await deps.treasury?.receive(u, { currency: invoice.currency, amount: input.amount, method: input.method, fundId: input.fundId, motif: `Règlement organisme, facture ${invoice.number}`, day: today(u) });
      const entry = trace ? { ...built, ...trace } : built;
      await u.insert(ledgerRef, entry, { action: 'settlement:record' });
      return view(invoice, [...ledger, entry]);
    }),

    /**
     * Règlement en lot d'un organisme : une seule opération pour plusieurs membres / factures. Chaque facture reçoit SA propre écriture de
     * règlement (reçu, solde et statut calculés facture par facture), toutes liées par `groupId`. Tout ou rien : un seul refus annule le lot.
     */
    settleOrganizationBatch: (input: { organizationId: string; allocations: Allocation[]; method: PaymentMethod; reference?: string; submissionId: string; fundId?: string }): Promise<{ groupId: string; count: number; total: number; views: InvoiceView[] }> => deps.run(async (u) => {
      deps.require(P.billing.settle);
      const groupId = `ogrp-${input.submissionId}`;
      const [invoices, all] = await Promise.all([u.list(invoicesRef), u.list(ledgerRef)]);
      if (all.some((e) => e.groupId === groupId)) throw new BusinessRuleError('billing.duplicatePayment', {}, 'conflict');
      const dues = organizationDues(invoices.map((invoice) => ({ invoice, ledger: all.filter((e) => e.invoiceId === invoice.id) })), input.organizationId);
      const picked = wrap(() => validateAllocations(dues, input.allocations));
      const chosen = picked.map((p) => ({ ...p, invoice: invoices.find((i) => i.id === p.invoiceId)! }));
      if (new Set(chosen.map((c) => c.invoice.currency)).size > 1) refuse('currencyMismatch');
      let ledger = all;
      const views: InvoiceView[] = [];
      let n = 0;
      const batchTotal = chosen.reduce((s, c) => s + c.amount, 0);
      const batchTrace = chosen.length > 0 ? await deps.treasury?.receive(u, { currency: chosen[0]!.invoice.currency, amount: batchTotal, method: input.method, fundId: input.fundId, motif: `Règlement organisme en lot (${chosen.length} factures)`, day: today(u) }) : undefined;
      for (const c of chosen) {
        const current = ledger.filter((e) => e.invoiceId === c.invoice.id);
        const part = batchTrace ? { fundId: batchTrace.fundId, tenderCurrency: batchTrace.tenderCurrency, tenderMinor: Math.round((batchTrace.tenderMinor * c.amount) / batchTotal) } : {};
        const entry = { ...part, ...wrap(() => buildSettlement({ id: `set-${input.submissionId}-${n}`, invoice: c.invoice, ledger: current, organizationId: input.organizationId, amount: c.amount, method: input.method, reference: input.reference, cashier: u.ctx.actor.name, now: u.now.toISOString() })), groupId };
        n += 1;
        await u.insert(ledgerRef, entry, { action: 'settlement:record' });
        ledger = [...ledger, entry];
        views.push(view(c.invoice, ledger));
      }
      return { groupId, count: chosen.length, total: chosen.reduce((s, c) => s + c.amount, 0), views };
    }),

    rejectOrganization: (input: { invoiceId: string; organizationId: string; amount: number; reason: string; transferToPatient: boolean; submissionId: string }): Promise<InvoiceView> => deps.run(async (u) => {
      deps.require(P.billing.settle);
      const { invoice, ledger } = await loadInvoice(u, input.invoiceId);
      const entry = wrap(() => buildRejection({ id: `rej-${input.submissionId}`, invoice, ledger, organizationId: input.organizationId, amount: input.amount, reason: input.reason, transferToPatient: input.transferToPatient, cashier: u.ctx.actor.name, now: u.now.toISOString() }));
      await u.insert(ledgerRef, entry, { action: 'rejection:record', reason: input.reason });
      return view(invoice, [...ledger, entry]);
    }),

    /** Exemption de frais de consultation : permission dédiée, motif obligatoire, tracée. */
    exemptFee: (input: { patientId: string; reason: string }): Promise<FeePayment> => deps.run(async (u) => {
      deps.require(P.billing.exempt);
      const patient = await deps.patient(u, input.patientId);
      if (!patient) refuse('patientNotFound');
      if (!input.reason.trim()) refuse('reasonRequired');
      const day = today(u);
      const fees = await u.list(feePaymentsRef);
      const current = feeStatus(fees, input.patientId, day);
      if (current.state === 'valid') refuse('feeStillValid', { until: current.validUntil ?? '' }, 'conflict');
      const exemption = buildExemption({ id: deps.newId('fee'), patientId: input.patientId, day, history: await feeHistory(u), reason: input.reason, by: u.ctx.actor.name });
      await u.insert(feePaymentsRef, exemption, { action: 'fee:exempt', reason: input.reason });
      return exemption;
    }),

    /** Nouvelle durée de validité : NON rétroactive (date d'effet ≥ aujourd'hui), historique conservé. */
    setFeeConfig: (input: { effectiveFrom: string; months: number; mode: ValidityMode; reason: string }): Promise<FeeConfigDoc> => deps.run(async (u) => {
      deps.require(P.billing.configure);
      if (!input.reason.trim()) refuse('reasonRequired');
      if (input.effectiveFrom < today(u)) refuse('configRetroactive');
      try { addCalendarMonths(input.effectiveFrom, input.months, input.mode); } catch { refuse('validityInvalid'); }
      const history = await feeHistory(u);
      if (history.some((h) => h.effectiveFrom === input.effectiveFrom)) refuse('configDateTaken', {}, 'conflict');
      const doc: FeeConfigDoc = { id: 'config', history: [...history, { effectiveFrom: input.effectiveFrom, months: input.months, mode: input.mode, changedBy: u.ctx.actor.name, reason: input.reason.trim() }] };
      await u.put(feeConfigRef, doc, { action: 'fee:config', reason: input.reason });
      return doc;
    }),

    /** Validation tracée d'une couverture : seule une couverture « validée » ouvre des droits. */
    validateCoverage: (input: { coverageId: string; status: ValidationStatus; note?: string }): Promise<PatientCoverage> => deps.run(async (u) => {
      deps.require(P.insurance.validate);
      if (input.status === 'rejected' && !(input.note ?? '').trim()) refuse('reasonRequired');
      return u.update(coveragesRef, input.coverageId, (c) => ({ ...c, status: input.status, history: [...c.history, { at: u.now.toISOString(), by: u.ctx.actor.name, status: input.status, note: input.note?.trim() || undefined }] }), { action: `coverage:${input.status}`, reason: input.note });
    }),

    grantAuthorization: (input: { coverageId: string; itemCode: string; patientId: string; reference?: string; note?: string }): Promise<AuthorizationGrant> => deps.run(async (u) => {
      deps.require(P.insurance.authorize);
      const cov = await u.get(coveragesRef, input.coverageId);
      if (!cov) refuse('coverageNotFound');
      const grant: AuthorizationGrant = { id: deps.newId('auth'), ...input, grantedBy: u.ctx.actor.name, at: u.now.toISOString() };
      await u.insert(authorizationsRef, grant, { action: 'authorization:grant' });
      return grant;
    }),

    /** Création d'une couverture : toujours « en attente », sans validation (jamais confirmée d'office). */
    createCoverage: (input: Omit<PatientCoverage, 'id' | 'status' | 'history'>): Promise<PatientCoverage> => deps.run(async (u) => {
      deps.require(P.insurance.register);
      if (input.validTo < input.validFrom) refuse('periodInvalid');
      if (!(await deps.patient(u, input.patientId))) refuse('patientNotFound');
      const row: PatientCoverage = { ...input, id: deps.newId('cov'), status: 'pending', history: [] };
      await u.insert(coveragesRef, row, { action: 'coverage:create' });
      return row;
    }),

    saveOrganization: (row: Organization): Promise<Organization> => deps.run(async (u) => { deps.require(P.insurance.manage); return u.put(organizationsRef, row, { action: 'organization:save' }); }),
    saveContract: (row: Contract): Promise<Contract> => deps.run(async (u) => {
      deps.require(P.insurance.manage);
      if (row.validTo < row.validFrom) refuse('periodInvalid');
      if (row.rules.some((r) => r.coverageBp < 0 || r.coverageBp > 10000)) refuse('rateInvalid');
      return u.put(contractsRef, row, { action: 'contract:save' });
    }),
    saveSubscription: (row: Subscription): Promise<Subscription> => deps.run(async (u) => { deps.require(P.insurance.manage); return u.put(subscriptionsRef, row, { action: 'subscription:save' }); }),
    saveCatalogItem: (row: CatalogItem): Promise<CatalogItem> => deps.run(async (u) => {
      // Médicaments et examens : droit propre au service concerné ; le reste du catalogue : configuration de la facturation.
      deps.require(row.category === 'pharmacy' ? P.pharmacy.catalog : row.category === 'laboratory' ? P.laboratory.catalog : P.billing.configure);
      if (!(row.price.minor >= 0)) refuse('amountInvalid');
      const label = row.label.trim().replace(/\s+/g, ' ');
      if (label.length < 2 || label.length > 120) refuse('catalogLabelLength');
      if (!/^[A-Z0-9-]{2,20}$/.test(row.code)) refuse('catalogCodeInvalid');
      const others = (await u.list(catalogRef)).filter((i) => i.id !== row.id);
      if (others.some((i) => i.code.toUpperCase() === row.code.toUpperCase())) refuse('catalogCodeTaken', { code: row.code }, 'conflict');
      if (others.some((i) => i.category === row.category && labelKey(i.label) === labelKey(label))) refuse('catalogLabelTaken', { label }, 'conflict');
      return u.put(catalogRef, { ...row, label }, { action: 'catalog:save' });
    }),

    /**
     * Importation en lot du catalogue et des prix des EXAMENS de laboratoire (création et mise à jour). Mêmes contrôles que la saisie manuelle,
     * appliqués ligne par ligne ; tout ou rien : un seul refus annule l'ensemble. Les lignes sont des unités mineures de la devise du catalogue.
     */
    importLabCatalog: (input: { items: { id?: string; code: string; label: string; price: number; active: boolean }[] }): Promise<{ created: number; updated: number }> => deps.run(async (u) => {
      deps.require(P.laboratory.catalog);
      if (input.items.length === 0 || input.items.length > 500) refuse('catalogImportSize');
      const rows = [...(await u.list(catalogRef))];
      const currency = rows[0]?.price.currency ?? 'USD';
      let created = 0;
      let updated = 0;
      for (const it of input.items) {
        if (!(Number.isSafeInteger(it.price) && it.price > 0)) refuse('amountInvalid');
        const label = it.label.trim().replace(/\s+/g, ' ');
        const code = it.code.trim().toUpperCase();
        if (label.length < 2 || label.length > 120) refuse('catalogLabelLength');
        if (!/^[A-Z0-9-]{2,20}$/.test(code)) refuse('catalogCodeInvalid');
        const current = it.id ? rows.find((r) => r.id === it.id) : undefined;
        if (it.id && (!current || current.category !== 'laboratory')) refuse('itemNotFound', { item: it.id });
        const others = rows.filter((r) => r.id !== current?.id);
        if (others.some((r) => r.code.toUpperCase() === code)) refuse('catalogCodeTaken', { code }, 'conflict');
        if (others.some((r) => r.category === 'laboratory' && labelKey(r.label) === labelKey(label))) refuse('catalogLabelTaken', { label }, 'conflict');
        if (current && current.code.toUpperCase() !== code) refuse('catalogCodeInvalid');
        const next: CatalogItem = current
          ? { ...current, label, price: money(it.price, current.price.currency), active: it.active }
          : { id: deps.newId('cat'), code, label, category: 'laboratory', price: money(it.price, currency), active: it.active };
        await u.put(catalogRef, next, { action: current ? 'catalog:import:update' : 'catalog:import:create' });
        if (current) { updated += 1; rows[rows.indexOf(current)] = next; } else { created += 1; rows.push(next); }
      }
      return { created, updated };
    }),

    /**
     * Importation d'un tarif complet (tous services) : prestations (création / mise à jour du prix de référence) et règles de la grille
     * (prix par catégorie de patient, âge, période). Tout ou rien. Montants en unités mineures de la devise du catalogue.
     */
    importTariffs: (input: {
      items: { id?: string; code: string; label: string; category: ServiceCategory; price: number; unit?: string }[];
      rules: { itemCode: string; categoryId?: string; age?: AgeGroup; price: number; validFrom: string; validTo?: string; note?: string }[];
    }): Promise<{ created: number; updated: number; rules: number }> => deps.run(async (u) => {
      deps.require(P.billing.configure);
      if (input.items.length + input.rules.length === 0 || input.items.length > 2000 || input.rules.length > 4000) refuse('tariffImportSize');
      const rows = [...(await u.list(catalogRef))];
      const currency = rows[0]?.price.currency ?? 'USD';
      let created = 0;
      let updated = 0;
      for (const it of input.items) {
        if (!(Number.isSafeInteger(it.price) && it.price > 0)) refuse('amountInvalid');
        const label = it.label.trim().replace(/\s+/g, ' ');
        const code = it.code.trim().toUpperCase();
        if (label.length < 2 || label.length > 120) refuse('catalogLabelLength');
        if (!/^[A-Z0-9-]{2,20}$/.test(code)) refuse('catalogCodeInvalid');
        const current = it.id ? rows.find((r) => r.id === it.id) : undefined;
        if (it.id && !current) refuse('itemNotFound', { item: it.id });
        const others = rows.filter((r) => r.id !== current?.id);
        if (others.some((r) => r.code.toUpperCase() === code)) refuse('catalogCodeTaken', { code }, 'conflict');
        if (others.some((r) => r.category === it.category && labelKey(r.label) === labelKey(label))) refuse('catalogLabelTaken', { label }, 'conflict');
        if (current && current.code.toUpperCase() !== code) refuse('catalogCodeInvalid');
        const unit = it.unit?.trim() || undefined;
        const next: CatalogItem = current
          ? { ...current, label, price: money(it.price, current.price.currency), ...(unit && !current.unit ? { unit } : {}) }
          : { id: deps.newId('cat'), code, label, category: it.category, price: money(it.price, currency), active: true, ...(unit ? { unit } : {}) };
        await u.put(catalogRef, next, { action: current ? 'catalog:import:update' : 'catalog:import:create' });
        if (current) { updated += 1; rows[rows.indexOf(current)] = next; } else { created += 1; rows.push(next); }
      }
      const existingRules = [...(await u.list(priceRulesRef))];
      let written = 0;
      for (const r of input.rules) {
        if (!(Number.isSafeInteger(r.price) && r.price > 0)) refuse('amountInvalid');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(r.validFrom) || (r.validTo !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(r.validTo) || r.validTo < r.validFrom))) refuse('periodInvalid');
        if (r.age !== undefined && r.age !== 'child' && r.age !== 'adult') refuse('priceRuleInvalid');
        const code = r.itemCode.trim().toUpperCase();
        if (!rows.some((i) => i.code.toUpperCase() === code)) refuse('itemNotFound', { item: code });
        const same = existingRules.find((x) => x.itemCode === code && x.categoryId === r.categoryId && x.age === r.age && x.validFrom === r.validFrom);
        const next: PriceRule = { id: same?.id ?? deps.newId('prc'), itemCode: code, price: r.price, validFrom: r.validFrom,
          ...(r.categoryId ? { categoryId: r.categoryId } : {}), ...(r.age ? { age: r.age } : {}), ...(r.validTo ? { validTo: r.validTo } : {}), ...(r.note ? { note: r.note } : {}) };
        await u.put(priceRulesRef, next, { action: same ? 'price-rule:update' : 'price-rule:create' });
        if (same) existingRules[existingRules.indexOf(same)] = next; else existingRules.push(next);
        written += 1;
      }
      return { created, updated, rules: written };
    }),

    /** Tableau de bord de la caisse : impayés, crédits, assureurs redevables, encaissé du jour. Lecture seule, sans toucher au reste du dossier financier. */
    watch: (): Promise<FinanceWatch> => deps.run(async (u) => {
      try { deps.require(P.billing.view); } catch { deps.require(P.insurance.view); }
      const [invoices, ledger, organizations, coverages] = await Promise.all([u.list(invoicesRef), u.list(ledgerRef), u.list(organizationsRef), u.list(coveragesRef)]);
      return financeWatch({ invoices: invoices.map((i) => view(i, ledger)), ledger, organizations, coverages, day: today(u), dayOf: (iso) => deps.day(new Date(iso)) });
    }),

    /** Tout ce dont les écrans ont besoin, en une seule lecture cohérente. */
    snapshot: (): Promise<{
      priceRules: PriceRule[];
      day: string; invoices: InvoiceView[]; ledger: LedgerEntry[]; catalog: CatalogItem[]; organizations: Organization[]; contracts: Contract[];
      coverages: PatientCoverage[]; subscriptions: Subscription[]; feePayments: FeePayment[]; feeHistory: ValidityConfig[]; authorizations: AuthorizationGrant[];
    }> => deps.run(async (u) => {
      const [invoices, ledger] = await Promise.all([u.list(invoicesRef), u.list(ledgerRef)]);
      return {
        priceRules: await u.list(priceRulesRef),
        day: today(u),
        invoices: invoices.map((i) => view(i, ledger)).sort((a, b) => b.invoice.createdAt.localeCompare(a.invoice.createdAt)),
        ledger: [...ledger].sort((a, b) => b.at.localeCompare(a.at)),
        catalog: await u.list(catalogRef), organizations: await u.list(organizationsRef), contracts: await u.list(contractsRef),
        coverages: await u.list(coveragesRef), subscriptions: await u.list(subscriptionsRef), feePayments: await u.list(feePaymentsRef),
        feeHistory: await feeHistory(u), authorizations: await u.list(authorizationsRef),
      };
    }),

    /** Droits de consultation d'un patient à la date du jour (accueil, caisse, médecin). */
    feeStatusFor: (patientId: string): Promise<FeeStatus> => deps.run(async (u) => feeStatus(await u.list(feePaymentsRef), patientId, today(u))),
  };
}

export type FinanceService = ReturnType<typeof createFinanceService>;
