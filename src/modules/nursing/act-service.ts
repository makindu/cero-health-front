import type { Unit } from '@/core/local/unit-of-work';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { BusinessRuleError } from '../_shared/business-error';
import { catalogRef } from '../finance/collections';
import type { FinanceDeps, FinanceService, InvoiceView } from '../finance/finance-service';
import { paymentPolicy } from '../patients/payment-policy';
import * as R from './act-rules';
import { ActError, type ActOrder, type ActPaymentState } from './act-rules';
import { actOrdersRef, administrationRef } from './care-collections';

/** Catégories du catalogue des tarifs prescriptibles ici : actes et soins du personnel soignant, et matériel utilisé (consommables). */
export const ACT_CATEGORIES: readonly string[] = ['nursing', 'procedure', 'consumable'];

export interface ActOrderView {
  order: ActOrder;
  invoice?: InvoiceView;
  paymentState: ActPaymentState;
  /** L'acte peut-il être réalisé du point de vue du paiement (assurance puis catégorie du patient) ? */
  cleared: boolean;
  paymentWaived: boolean;
}

function wrap<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ActError) throw new BusinessRuleError(`act.${e.code}`, e.params, 'validation');
    throw e;
  }
}
const refuse = (code: string, params: Record<string, string | number> = {}, kind: 'validation' | 'conflict' = 'validation'): never => {
  throw new BusinessRuleError(`act.${code}`, params, kind);
};

export function createActService(deps: FinanceDeps, finance: FinanceService) {
  /**
   * Paiement : la facture est calculée par le moteur de facturation (la couverture de l'assureur passe d'abord, le reste revient
   * au patient). Si le reste dû est nul, l'acte est réglé ; sinon la catégorie du patient dit s'il doit payer avant.
   */
  async function toView(u: Unit, order: ActOrder): Promise<ActOrderView> {
    const invoice = await finance.inUnit.invoiceState(u, order.invoiceId);
    const waived = !(await paymentPolicy(u, order.patientId)).care;
    const gate: R.ActPaymentGate = {
      waived,
      patientBalance: invoice ? invoice.balances.patientBalance : Number.MAX_SAFE_INTEGER,
      creditAuthorized: Boolean(invoice?.invoice.credit),
      cancelledInvoice: !invoice || invoice.status === 'cancelled',
    };
    return { order, invoice, paymentState: R.paymentStateOf(gate), cleared: order.status === 'active' && R.actCleared(gate), paymentWaived: waived };
  }

  return {
    inUnit: { view: toView },

    list: (): Promise<ActOrderView[]> => deps.run(async (u) => {
      const orders = (await u.list(actOrdersRef)).sort((a, b) => b.prescribedAt.localeCompare(a.prescribedAt));
      return Promise.all(orders.map((o) => toView(u, o)));
    }),

    /** Actes proposés au médecin : catalogue des tarifs, catégories soins infirmiers et actes, actifs. */
    catalog: (): Promise<{ id: string; code: string; label: string }[]> => deps.run(async (u) =>
      (await u.list(catalogRef)).filter((c) => ACT_CATEGORIES.includes(c.category) && c.active).map((c) => ({ id: c.id, code: c.code, label: c.label }))),

    /** Prescription d'actes + facture (tarification complète) dans UNE transaction : les deux existent ou aucune. */
    order: (input: { patientId: string; lines: { catalogItemId: string; quantity: number }[]; note: string; consultationId?: string }): Promise<ActOrderView> => deps.run(async (u) => {
      try { deps.require(P.consultations.update); } catch { deps.require(P.hospitalization.visitRecord); } // le médecin, ou le soignant qui enregistre la visite d'hospitalisation
      const patient = await deps.patient(u, input.patientId);
      if (!patient) refuse('patientNotFound');
      if (patient!.mergedInto) refuse('patientMerged');
      const catalog = await u.list(catalogRef);
      const resolved = input.lines.map((l, index) => {
        const item = catalog.find((c) => c.id === l.catalogItemId && ACT_CATEGORIES.includes(c.category));
        if (!item) return refuse('actNotInCatalog', { line: index + 1 });
        if (!item.active) return refuse('actInactive', { line: index + 1 });
        return { catalogItemId: item.id, code: item.code, label: item.label, quantity: l.quantity };
      });
      const lines = wrap(() => R.checkLines(resolved));
      const existing = await u.list(actOrdersRef);
      const orderId = deps.newId('act');
      const invoice = await finance.inUnit.createInvoice(u, {
        patientId: input.patientId,
        lines: lines.map((l) => ({ itemId: l.catalogItemId, quantity: l.quantity })),
        sources: lines.map((l) => ({ module: 'care-acts', ref: `${orderId}:${l.code}` })),
        episodeId: input.consultationId,
      });
      const order = wrap(() => R.buildActOrder({
        id: orderId, number: R.nextActNumber(existing, Number(deps.day(u.now).slice(0, 4))), patientId: input.patientId, patientName: patient!.fullName,
        consultationId: input.consultationId, lines, note: input.note, by: u.ctx.actor.name, now: u.now.toISOString(), invoiceId: invoice.invoice.id,
      }));
      await u.insert(actOrdersRef, order, { action: 'act:order' });
      return toView(u, order);
    }),

    /** Annulation : impossible si un acte a déjà été réalisé ou si la facture est déjà payée (le remboursement passe par la caisse). */
    cancel: (input: { orderId: string; reason: string }): Promise<ActOrderView> => deps.run(async (u) => {
      deps.require(P.consultations.update);
      const order = await u.get(actOrdersRef, input.orderId);
      if (!order) return refuse('notFound');
      const given = (await u.list(administrationRef)).some((a) => a.kind === 'act' && a.rxId === order.id);
      const view = await toView(u, order);
      if ((view.invoice?.balances.patientPaid ?? 0) > 0) return refuse('paidAlready', {}, 'conflict');
      const next = wrap(() => R.cancelActOrder(order, { by: u.ctx.actor.name, now: u.now.toISOString(), reason: input.reason }, given));
      if (view.invoice && view.invoice.status !== 'cancelled') await finance.inUnit.cancelInvoice(u, { invoiceId: order.invoiceId, reason: `${order.number} : ${input.reason}` });
      await u.update(actOrdersRef, next.id, () => next, { action: 'act:cancel', reason: input.reason });
      return toView(u, next);
    }),
  };
}

export type ActService = ReturnType<typeof createActService>;
