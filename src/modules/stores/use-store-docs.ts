import { useTranslation } from 'react-i18next';
import { useAuth } from '@/core/auth/cero-id';
import { useFormatters } from '@/core/i18n/useFormatters';
import { documentLetterhead, useLetterheadReady } from '../_shared/export/local-letterhead';
import type { DocLetterhead, DocMeta } from '../_shared/export/document-model';
import { useMoney } from '../finance/use-finance';
import { STOCK_CURRENCY } from './cost-input';
import type { CardLabels, ConsumptionLabels, PurchaseLabels } from './store-reports';

/** Libellés et mise en page des documents du magasin (fiche de stock, registre des achats), dans la langue de l'utilisateur. */
export function useStoreDocs() {
  const { t, i18n } = useTranslation('stores');
  const f = useFormatters();
  const money = useMoney();
  const { activeFacility } = useAuth();
  useLetterheadReady();
  const base = {
    money: (minor: number) => money(minor, STOCK_CURRENCY),
    number: (n: number) => f.number(n),
    date: (iso: string) => f.date(iso),
    unknown: t('doc.none'),
  };
  const generated = (): string => `${t('doc.generated')} ${f.dateTime(new Date())}`;
  const monthName = (month: string): string => new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T12:00:00`));
  const meta = (title: string, footer: string): DocMeta => { let lh: DocLetterhead | undefined; return {
    title, footer, pageLabel: t('doc.page'),
    ...((lh = documentLetterhead(activeFacility?.name)) ? { letterhead: lh } : {}),
  }; };
  const cardLabels = (): CardLabels => ({
    ...base, title: t('doc.cardTitle'), generated: generated(), kind: (k) => t(`kind.${k}`), none: t('doc.none'),
    facts: { item: t('doc.item'), store: t('doc.store'), location: t('doc.location'), pack: t('doc.pack'), alarm: t('doc.alarm'), max: t('doc.max') },
    headers: [t('card.date'), t('card.origin'), t('card.expiry'), t('card.in'), t('card.out'), t('card.left'), t('card.unitPrice'), t('stock.value')],
    signature: [t('doc.keeper'), t('doc.checker')],
  });
  const purchaseLabels = (storeName: string, from: string, to: string): PurchaseLabels => ({
    ...base, title: t('doc.purchasesTitle'), store: `${t('doc.store')} : ${storeName}`, period: t('doc.period', { from: f.date(from), to: f.date(to) }), generated: generated(),
    headers: [t('purchases.date'), t('purchases.supplier'), t('purchases.designation'), t('purchases.quantity'), t('card.unitPrice'), t('purchases.total')],
    monthTotal: (m) => t('doc.monthTotal', { month: monthName(m) }), grandTotal: t('doc.grandTotal'), withoutPrice: (n) => t('doc.withoutPrice', { n }), empty: t('doc.emptyPurchases'),
    signature: [t('doc.keeper'), t('doc.logistics')],
  });
  const consumptionLabels = (period: { from: string; to: string }, unitName: (id: string) => string): ConsumptionLabels => ({
    ...base, title: t('doc.consumptionTitle'), period: t('doc.period', { from: f.date(period.from), to: f.date(period.to) }), generated: generated(), unitName, withoutPrice: (n) => t('doc.withoutPrice', { n }), empty: t('doc.emptyConsumption'), total: t('doc.grandTotal'),
    headers: [t('purchases.date'), t('consume.motif'), t('consume.beneficiary'), t('purchases.designation'), t('purchases.quantity'), t('stock.value')],
    motifTotals: t('consume.byMotif'), beneficiaryTotals: [t('consume.byBeneficiary'), t('consume.count'), t('stock.value')], signature: [t('doc.keeper'), t('doc.checker')],
  });
  return { meta, cardLabels, purchaseLabels, consumptionLabels };
}
