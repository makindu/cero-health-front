import { useTranslation } from 'react-i18next';
import { useAuth } from '@/core/auth/cero-id';
import { useFormatters } from '@/core/i18n/useFormatters';
import { documentLetterhead, useLetterheadReady } from '../_shared/export/local-letterhead';
import type { DocMeta } from '../_shared/export/document-model';
import { useMoney } from '../finance/use-finance';
import { STOCK_CURRENCY } from '../stores/cost-input';
import type { SupplyDocLabels } from './supply-doc';
import type { SupplyRequest } from './supply-rules';

export function useSupplyDocs() {
  const { t } = useTranslation('supply');
  const f = useFormatters();
  const money = useMoney();
  const { activeFacility } = useAuth();
  useLetterheadReady();
  const meta = (title: string): DocMeta => { const lh = documentLetterhead(activeFacility?.name); return { title, footer: title, pageLabel: t('doc.page'), ...(lh ? { letterhead: lh } : {}) }; };
  const labels = (r: SupplyRequest): SupplyDocLabels => ({
    title: (n) => t('doc.title', { number: n }), money: (m) => money(m, STOCK_CURRENCY), number: (n) => f.number(n), date: (iso) => f.date(iso), unknown: t('doc.none'),
    facts: { requester: t('doc.requester'), service: t('doc.service'), date: t('doc.date'), subject: t('field.subject'), neededBy: t('field.neededBy'), destination: t('field.destination'), status: t('doc.status'), authorized: t('doc.authorized') },
    headers: [t('doc.designation'), t('doc.requested'), t('doc.granted'), t('doc.unitPrice'), t('doc.lineTotal')], total: t('doc.total'), estimated: t('doc.partial'), status: t(`status.${r.status}`),
    steps: { requested: t('steps.requested'), checked: t('steps.checked'), approved: t('steps.approved'), received: t('steps.received'), closed: r.closed ? t(`status.${r.closed.stage}`) : '' },
    signature: [t('doc.sigRequester'), t('doc.sigLogistics'), t('doc.sigApprover'), t('doc.sigReceiver')], generated: `${t('doc.generated')} ${f.dateTime(new Date())}`,
  });
  return { meta, labels };
}
