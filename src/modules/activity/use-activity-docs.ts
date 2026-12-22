import { useTranslation } from 'react-i18next';
import { useAuth } from '@/core/auth/cero-id';
import { useFormatters } from '@/core/i18n/useFormatters';
import { useMoney } from '../finance/use-finance';
import type { DocLetterhead, DocMeta } from '../_shared/export/document-model';
import { LANDSCAPE_CONTENT_PT, documentLetterhead, useLetterheadReady } from '../_shared/export/local-letterhead';
import type { Granularity } from './movement-rules';
import { STOCK_CURRENCY } from '../stores/cost-input';
import type { ClosureLabels } from './closure-doc';
import type { SectionLabels } from './closure-sections';
import type { MovementLabels } from './movement-doc';
import type { ResultLabels } from './result-doc';

/** Libellés et mise en page des documents d'activité, dans la langue de l'utilisateur. */
export function useActivityDocs() {
  const { t, i18n } = useTranslation('activity');
  const f = useFormatters();
  const { activeFacility } = useAuth();
  const money = useMoney();
  useLetterheadReady();
  const monthName = (month: string): string => new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T12:00:00`));
  const periodLabel = (granularity: Granularity) => (p: string): string => (granularity === 'month' ? monthName(p) : granularity === 'week' ? t('weekOf', { date: f.date(p) }) : f.date(p));
  const meta = (title: string, footer: string, landscape = false): DocMeta => { let lh: DocLetterhead | undefined; return { title, footer, pageLabel: t('doc.page'), ...(landscape ? { landscape } : {}), ...((lh = documentLetterhead(activeFacility?.name, landscape ? LANDSCAPE_CONTENT_PT : undefined)) ? { letterhead: lh } : {}) }; };
  const movementLabels = (from: string, to: string, granularity: Granularity): MovementLabels => ({
    title: t('movements.title'), period: t('doc.period', { from: f.date(from), to: f.date(to) }), generated: `${t('doc.generated')} ${f.dateTime(new Date())}`, empty: t('movements.empty'), subtotal: t('doc.subtotal'), grandTotal: t('doc.grandTotal'),
    headers: [t('cols.period'), t('cols.service'), t('cols.admissions'), t('cols.discharges'), t('cols.deceased'), t('cols.referrals'), t('cols.againstAdvice'), t('cols.transfersIn'), t('cols.transfersOut'), t('cols.ambulatory')],
    periodLabel: periodLabel(granularity), serviceLabel: (s) => t(`common:services.${s}`, { defaultValue: s }), number: (n) => f.number(n), signature: [t('doc.prepared'), t('doc.approved')],
  });
  const resultLabels = (from: string, to: string): ResultLabels => ({
    title: t('result.title'), period: t('doc.period', { from: f.date(from), to: f.date(to) }), generated: `${t('doc.generated')} ${f.dateTime(new Date())}`, empty: t('result.empty'), none: t('result.none'),
    grandTotal: t('doc.grandTotal'), headers: [t('result.cols.service'), t('result.cols.invoiced'), t('result.cols.collected'), t('result.cols.expenses'), t('result.cols.net')],
    currency: (code) => t('result.currency', { code }), money: (minor, currency) => money(minor, currency), pending: (count) => t('result.pending', { count }), basis: t('result.basis'), signature: [t('doc.prepared'), t('doc.approved')],
  });
  const sectionLabels = (from: string): SectionLabels => ({
    indicator: t('synthesis.indicator'), value: t('synthesis.value'), invoiced: t('result.cols.invoiced'), collected: t('result.cols.collected'), expenses: t('result.cols.expenses'), net: t('result.cols.net'),
    none: t('synthesis.none'), unreadable: t('closures.unreadable'), maintenanceKinds: [t('maintenanceKinds.preventive'), t('maintenanceKinds.corrective'), t('maintenanceKinds.inspection')], category: t('synthesis.category'), amount: t('synthesis.amount'), total: t('doc.grandTotal'),
    patientRows: [t('cols.admissions'), t('cols.discharges'), t('cols.deceased'), t('cols.referrals'), t('cols.againstAdvice'), t('cols.transfersIn'), t('cols.transfersOut'), t('cols.ambulatory')],
    supplyRows: [t('synthesis.supplyCreated'), t('synthesis.supplyReceived'), t('synthesis.supplyAmount'), t('synthesis.supplyRejected'), t('synthesis.supplyCancelled')],
    motif: t('synthesis.motif'), worth: t('synthesis.worth'), withoutPrice: (n) => t('synthesis.withoutPrice', { count: n }),
    money: (minor, currency) => money(minor, currency), stockCurrency: STOCK_CURRENCY, number: (n) => f.number(n),
    movement: movementLabels(from, from, 'month'), result: resultLabels(from, from),
  });
  const sectionTitle = (id: string): string => t(`closures.sections.${id}`, { defaultValue: id });
  const closureLabels = (month: string, closedAt: string, closedBy: string): ClosureLabels => ({
    title: t('closures.docTitle', { month: monthName(month) }), closedLine: t('closures.closedLine', { date: f.dateTime(new Date(closedAt)), by: closedBy }), frozen: t('closures.frozen'), note: t('synthesis.note'),
    titleOf: sectionTitle, sections: sectionLabels(`${month}-01`), signature: [t('doc.prepared'), t('doc.approved')],
  });
  return { meta, movementLabels, resultLabels, closureLabels, sectionTitle, monthName };
}
