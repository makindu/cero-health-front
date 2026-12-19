import type { Unit } from '@/core/local/unit-of-work';
import { paymentPolicy } from '../patients/payment-policy';
import { defineCollection } from '@/core/local/unit-of-work';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { catalogRef } from '../finance/collections';
import type { FinanceDeps, FinanceService, InvoiceView } from '../finance/finance-service';
import * as R from './lab-rules';
import { LabError, orderParts, type LabOrder, type LabPriority, type LabResultValue, type LabTestLine } from './lab-rules';
import { emptySpec, isComposite, parseRangeText, partsFor } from './lab-specs';
import { labSpecsRef, readSpecs, type StoredSpec } from './lab-specs-store';

export const LAB_COLLECTION = 'health-lab-orders-local';
export const labOrdersRef = defineCollection<LabOrder>(LAB_COLLECTION);

/** Paiement partiel : ce que le patient a payé et la part de chaque examen (pour choisir ceux qu'il règle). */
export interface LabAllocation {
  /** Total encaissé auprès du patient sur la facture. */
  paid: number;
  /** Part encaissée non encore affectée à des examens débloqués. */
  available: number;
  lines: { code: string; label: string; share: number }[];
}

export interface LabOrderView {
  order: LabOrder;
  /** Présent tant que la demande est bloquée par le paiement : permet de débloquer les examens réglés. */
  allocation?: LabAllocation;
  invoice?: InvoiceView;
  /** Le prélèvement est-il autorisé du point de vue du paiement ? */
  paymentCleared: boolean;
  paymentState: 'paid' | 'unpaid' | 'credit' | 'exception' | 'invoiceCancelled' | 'waived';
  paymentWaived: boolean;
  /** Mode API : le paiement est contrôlé par le serveur (rien à afficher côté facture). */
  serverSide?: boolean;
}

function wrap<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof LabError) throw new BusinessRuleError(`lab.${e.code}`, e.params, e.code === 'wrongStatus' ? 'conflict' : 'validation');
    throw e;
  }
}
const refuse = (code: string, kind: 'validation' | 'conflict' = 'validation'): never => {
  throw new BusinessRuleError(`lab.${code}`, {}, kind);
};

export function createLabService(deps: FinanceDeps, finance: FinanceService) {
  const gateFor = (view: InvoiceView | undefined, waived = false): R.PaymentGate => ({
    waived,
    patientBalance: view ? view.balances.patientBalance : Number.MAX_SAFE_INTEGER,
    creditAuthorized: Boolean(view?.invoice.credit),
    cancelledInvoice: !view || view.status === 'cancelled',
  });

  async function toView(u: Unit, order: LabOrder): Promise<LabOrderView> {
    const invoice = await finance.inUnit.invoiceState(u, order.invoiceId);
    const waived = !(await paymentPolicy(u, order.patientId)).lab;
    const gate = gateFor(invoice, waived);
    const cleared = R.paymentCleared(order, gate);
    const state: LabOrderView['paymentState'] = gate.cancelledInvoice ? 'invoiceCancelled' : gate.patientBalance <= 0 ? 'paid' : gate.waived ? 'waived' : gate.creditAuthorized ? 'credit' : order.paymentException ? 'exception' : 'unpaid';
    const view: LabOrderView = { order, invoice, paymentCleared: cleared, paymentState: state, paymentWaived: waived };
    if (invoice && order.status === 'requested' && !cleared && invoice.status !== 'cancelled') view.allocation = await allocationOf(u, order, invoice);
    return view;
  }

  /** Part patient d'un examen = part patient de sa ligne de facture. */
  const shareOf = (invoice: InvoiceView, order: LabOrder, t: LabTestLine): number =>
    invoice.invoice.lines.find((l) => l.source?.ref === (t.lineRef ?? `${order.id}:${t.code}`))?.patientShare ?? 0;

  async function allocationOf(u: Unit, order: LabOrder, invoice: InvoiceView): Promise<LabAllocation> {
    const siblings = (await u.list(labOrdersRef)).filter((o) => o.invoiceId === order.invoiceId && o.id !== order.id && o.released && o.status !== 'cancelled');
    const used = siblings.reduce((s, o) => s + o.tests.reduce((n, t) => n + shareOf(invoice, o, t), 0), 0);
    const paid = invoice.balances.patientPaid;
    return { paid, available: Math.max(0, paid - used), lines: order.tests.map((t) => ({ code: t.code, label: t.label, share: shareOf(invoice, order, t) })) };
  }

  async function load(u: Unit, id: string): Promise<LabOrder> {
    const order = await u.get(labOrdersRef, id);
    if (!order) refuse('notFound');
    return order!;
  }

  const save = async (u: Unit, next: LabOrder, action: string, reason?: string) => {
    await u.update(labOrdersRef, next.id, () => next, { action, reason });
    return toView(u, next);
  };

  /** Complète les fiches techniques avec l'unité et les valeurs de référence saisies par le laborantin (jamais un examen composé). */
  async function rememberSpecs(u: Unit, order: LabOrder, results: readonly LabResultValue[], codes: readonly string[]): Promise<void> {
    const specs = await readSpecs(u);
    const parts = orderParts(order);
    for (const code of new Set(codes)) {
      const part = parts.find((x) => x.code === code);
      const r = results.find((x) => x.code === code);
      if (!part || !r) continue;
      const known: StoredSpec | undefined = specs.find((s) => s.itemId === part.itemId);
      if (known && isComposite(known)) continue;
      const bounds = parseRangeText(r.referenceRange);
      const row: StoredSpec = {
        ...(known ?? { ...emptySpec(part.itemId), id: part.itemId }),
        unit: r.unit, low: bounds?.low ?? null, high: bounds?.high ?? null, refText: bounds ? '' : r.referenceRange,
        updatedAt: u.now.toISOString(), updatedBy: u.ctx.actor.name,
      };
      if (known) await u.update(labSpecsRef, known.id, () => row, { action: 'lab-spec:update' });
      else await u.insert(labSpecsRef, row, { action: 'lab-spec:create' });
    }
  }

  return {
    list: (): Promise<LabOrderView[]> => deps.run(async (u) => {
      const orders = (await u.list(labOrdersRef)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      return Promise.all(orders.map((o) => toView(u, o)));
    }),

    /** Examens facturables du catalogue (catégorie laboratoire, actifs). */
    catalog: (): Promise<{ id: string; code: string; label: string }[]> => deps.run(async (u) =>
      (await u.list(catalogRef)).filter((c) => c.category === 'laboratory' && c.active).map((c) => ({ id: c.id, code: c.code, label: c.label }))),

    /** Demande d'examens + facture (tarification complète) dans UNE transaction : les deux existent ou aucune. */
    order: (input: { patientId: string; testItemIds: string[]; priority: LabPriority; clinicalNote: string; consultationId?: string; visitId?: string; primaryCoverageId?: string; secondaryCoverageId?: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.order);
      if (input.testItemIds.length === 0) refuse('testsRequired');
      if (new Set(input.testItemIds).size !== input.testItemIds.length) refuse('duplicateTest');
      const patient = await deps.patient(u, input.patientId);
      if (!patient) refuse('patientNotFound');
      if (patient!.mergedInto) refuse('patientMerged');
      const catalog = await u.list(catalogRef);
      const specs = await readSpecs(u);
      const labItems = catalog.filter((c) => c.category === 'laboratory');
      const orderId = deps.newId('lab');
      const tests: LabTestLine[] = input.testItemIds.map((id) => {
        const item = labItems.find((c) => c.id === id);
        if (!item) refuse('testNotInCatalog');
        if (!item!.active) refuse('testInactive');
        // Examen composé : ses composants (avec unité et valeurs de référence au jour de la demande) sont les paramètres à saisir.
        return { code: item!.code, label: item!.label, catalogItemId: item!.id, lineRef: `${orderId}:${item!.code}`, parts: partsFor(item!, specs, labItems) };
      });
      const existing = await u.list(labOrdersRef);
      const invoice = await finance.inUnit.createInvoice(u, {
        patientId: input.patientId,
        lines: tests.map((t) => ({ itemId: t.catalogItemId, quantity: 1 })),
        sources: tests.map((t) => ({ module: 'laboratory', ref: `${orderId}:${t.code}` })),
        primaryCoverageId: input.primaryCoverageId, secondaryCoverageId: input.secondaryCoverageId, episodeId: input.consultationId,
      });
      const order = wrap(() => R.buildOrder({
        id: orderId, number: R.nextLabNumber(existing, Number(deps.day(u.now).slice(0, 4))), patientId: input.patientId, patientName: patient!.fullName,
        consultationId: input.consultationId, tests, priority: input.priority, clinicalNote: input.clinicalNote, by: u.ctx.actor.name, now: u.now.toISOString(), invoiceId: invoice.invoice.id,
      }));
      await u.insert(labOrdersRef, order, { action: 'lab:order' });
      return toView(u, order);
    }),

    /**
     * Paiement partiel : le patient n'a réglé qu'une partie des examens. On choisit ceux qu'il règle ; ils sont séparés dans une nouvelle demande
     * débloquée (prélèvement possible). Les autres restent bloqués dans la demande d'origine jusqu'à leur paiement. Jamais plus que ce qui est encaissé.
     */
    release: (input: { orderId: string; codes: string[] }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.collect);
      const order = await load(u, input.orderId);
      const view = await toView(u, order);
      if (!view.invoice) return refuse('noInvoice');
      if (view.paymentCleared) return refuse('alreadyCleared');
      const allocation = view.allocation ?? await allocationOf(u, order, view.invoice);
      const cost = input.codes.reduce((s, c) => s + (allocation.lines.find((l) => l.code === c)?.share ?? 0), 0);
      if (cost > allocation.available) throw new BusinessRuleError('lab.releaseExceedsPaid', { cost: (cost / 100).toFixed(2), available: (allocation.available / 100).toFixed(2) }, 'validation');
      const all = await u.list(labOrdersRef);
      const { released, remaining } = wrap(() => R.splitForPayment(order, input.codes, { newId: deps.newId('lab'), newNumber: R.nextLabNumber(all, Number(deps.day(u.now).slice(0, 4))) }));
      if (remaining) {
        await u.update(labOrdersRef, order.id, () => remaining, { action: 'lab:split-remaining' });
        await u.insert(labOrdersRef, released, { action: 'lab:split-released' });
      } else {
        await u.update(labOrdersRef, order.id, () => released, { action: 'lab:release' });
      }
      return toView(u, released);
    }),

    grantPaymentException: (input: { orderId: string; reason: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.exception);
      const order = await load(u, input.orderId);
      return save(u, wrap(() => R.grantException(order, { by: u.ctx.actor.name, now: u.now.toISOString(), reason: input.reason })), 'lab:payment-exception', input.reason);
    }),

    collect: (input: { orderId: string; sampleNote: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.collect);
      const order = await load(u, input.orderId);
      const view = await toView(u, order);
      return save(u, wrap(() => R.collect(order, { by: u.ctx.actor.name, now: u.now.toISOString(), sampleNote: input.sampleNote }, gateFor(view.invoice, view.paymentWaived))), 'lab:collect');
    }),

    start: (input: { orderId: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.resultsEnter);
      const order = await load(u, input.orderId);
      return save(u, wrap(() => R.start(order, { by: u.ctx.actor.name, now: u.now.toISOString() })), 'lab:start');
    }),

    /** `remember` : paramètres dont l'unité et les valeurs de référence saisies sont mémorisées dans la fiche de l'examen pour les prochaines demandes. */
    enterResults: (input: { orderId: string; values: LabResultValue[]; remember?: string[] }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.resultsEnter);
      const order = await load(u, input.orderId);
      const next = wrap(() => R.enterResults(order, input.values, { by: u.ctx.actor.name, now: u.now.toISOString() }));
      if (input.remember?.length) await rememberSpecs(u, order, next.results, input.remember);
      return save(u, next, 'lab:results');
    }),

    reopenResults: (input: { orderId: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.resultsEnter);
      const order = await load(u, input.orderId);
      return save(u, wrap(() => R.reopenResults(order)), 'lab:reopen');
    }),

    validate: (input: { orderId: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.resultsValidate);
      const order = await load(u, input.orderId);
      return save(u, wrap(() => R.validate(order, { by: u.ctx.actor.name, now: u.now.toISOString() })), 'lab:validate');
    }),

    amend: (input: { orderId: string; values: LabResultValue[]; reason: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.resultsValidate);
      const order = await load(u, input.orderId);
      return save(u, wrap(() => R.amend(order, input.values, { by: u.ctx.actor.name, now: u.now.toISOString(), reason: input.reason })), 'lab:amend', input.reason);
    }),

    /** Annulation avant prélèvement. La facture est annulée dans la même transaction si rien n'a été payé ; sinon le remboursement reste à faire en caisse. */
    cancel: (input: { orderId: string; reason: string }): Promise<LabOrderView> => deps.run(async (u) => {
      deps.require(P.laboratory.order);
      const order = await load(u, input.orderId);
      const view = await toView(u, order);
      const paid = (view.invoice?.balances.patientPaid ?? 0) > 0;
      const next = wrap(() => R.cancel(order, { by: u.ctx.actor.name, now: u.now.toISOString(), reason: input.reason, refundPending: paid }));
      // Facture partagée (demande scindée pour un paiement partiel) : on n'annule la facture que si plus aucune autre demande active ne l'utilise.
      const sharing = (await u.list(labOrdersRef)).some((o) => o.invoiceId === order.invoiceId && o.id !== order.id && o.status !== 'cancelled');
      if (view.invoice && view.invoice.status !== 'cancelled' && !paid && !sharing) await finance.inUnit.cancelInvoice(u, { invoiceId: order.invoiceId, reason: `${order.number} : ${input.reason}` });
      return save(u, next, 'lab:cancel', input.reason);
    }),
  };
}

export type LabService = ReturnType<typeof createLabService>;
