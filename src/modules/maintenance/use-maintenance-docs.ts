import { useTranslation } from 'react-i18next';
import { useAuth } from '@/core/auth/cero-id';
import { useFormatters } from '@/core/i18n/useFormatters';
import type { DocLetterhead, DocMeta } from '../_shared/export/document-model';
import { LANDSCAPE_CONTENT_PT, documentLetterhead, useLetterheadReady } from '../_shared/export/local-letterhead';
import type { MaintenanceLabels } from './maintenance-doc';
import { BUILTIN_KINDS } from './maintenance-rules';

/** Libellés et mise en page du rapport de maintenance, dans la langue de l'utilisateur (PDF en paysage). */
export function useMaintenanceDocs() {
  const { t } = useTranslation('maintenance');
  const f = useFormatters();
  const { activeFacility } = useAuth();
  useLetterheadReady();
  const meta = (title: string): DocMeta => { let lh: DocLetterhead | undefined; return { title, footer: title, pageLabel: t('doc.page'), landscape: true, ...((lh = documentLetterhead(activeFacility?.name, LANDSCAPE_CONTENT_PT)) ? { letterhead: lh } : {}) }; };
  const kind = (r: { kind: string; kindName: string }): string => (BUILTIN_KINDS.includes(r.kind) ? t(`kind.${r.kind}`) : r.kindName || r.kind);
  const labels = (from: string, to: string): MaintenanceLabels => ({
    title: t('report.title'), period: t('doc.period', { from: f.date(from), to: f.date(to) }), generated: `${t('doc.generated')} ${f.dateTime(new Date())}`, empty: t('report.empty'),
    subtotal: (unit, n) => t('doc.subtotal', { unit, count: n }), grandTotal: (n) => t('doc.grandTotal', { count: n }),
    headers: [t('cols.date'), t('cols.service'), t('cols.place'), t('cols.equipment'), t('cols.kind'), t('cols.intervention'), t('cols.technician')],
    date: (iso) => f.date(iso), kind, kindCount: (k) => kind({ kind: k.kind, kindName: k.name }), external: t('external'),
    byKind: (items) => `${t('doc.byKind')} ${items.join(' · ')}`, signature: [t('doc.prepared'), t('doc.approved')],
  });
  return { meta, labels, kind };
}
