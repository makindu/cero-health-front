import { useQueryClient } from '@tanstack/react-query';
import { Eye, FileText, Lock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { queryKeys } from '@/core/api/query-client';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { usePreferences } from '@/core/preferences/preferences-store';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { PDF_MIME, downloadBytes, safeFilename } from '../_shared/export/download';
import { ActionDialog } from '../finance/ActionDialog';
import { civilDay } from '../structure/periods';
import { useStoreMutation } from '../stores/use-stores';
import { closureBlockList, closureBlocks, type ClosureLabels } from './closure-doc';
import { SECTION_IDS, pendingExpensesOf } from './closure-sections';
import { readClosureTemplate, type ClosureTemplate } from './closure-template';
import type { MonthClosure } from './closure-ref';
import { closures } from './closure-service';
import { useActivityDocs } from './use-activity-docs';
import { useClosurePreview, useClosures } from './use-activity';

const NOTE_MAX = 2000;

/** Aperçu : montre les observations en cours de saisie dans la partie « Observations ». */
const withObservations = (c: MonthClosure, text: string): MonthClosure => ({ ...c, sections: { ...c.sections, observations: { v: 1, data: { text: text.trim() } } } });

/** Les 12 derniers mois révolus, du plus récent au plus ancien, plus le mois en cours (non clôturable). */
function months(): string[] {
  const now = new Date();
  return Array.from({ length: 13 }, (_, i) => civilDay(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7));
}

/** Clôture mensuelle : un mois révolu, sans dépense à valider, se ferme une fois pour toutes ; ses chiffres sont alors figés. */
export function ClosuresPanel() {
  const { t } = useTranslation('activity');
  const f = useFormatters();
  const docs = useActivityDocs();
  const list = useClosures();
  const [closing, setClosing] = useState<string | null>(null);
  const [viewing, setViewing] = useState<MonthClosure | null>(null);
  const byMonth = useMemo(() => new Map((list.data ?? []).map((c) => [c.month, c])), [list.data]);
  const current = civilDay(new Date()).slice(0, 7);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('closures.intro')}</p>
      <Card>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('closures.title')}</caption>
            <thead className="text-muted-foreground"><tr><th scope="col" className="p-2 text-start">{t('closures.month')}</th><th scope="col" className="p-2 text-start">{t('closures.status')}</th><th scope="col" className="p-2 text-end"><span className="sr-only">{t('closures.actions')}</span></th></tr></thead>
            <tbody>
              {months().map((m) => {
                const c = byMonth.get(m);
                return (
                  <tr key={m} className="border-t border-border">
                    <td className="p-2 font-medium capitalize">{docs.monthName(m)}</td>
                    <td className="p-2">
                      {c ? <span className="inline-flex flex-wrap items-center gap-2"><StatusBadge tone="success" icon={Lock}>{t('closures.closed')}</StatusBadge><span className="text-muted-foreground">{t('closures.closedLine', { date: f.dateTime(new Date(c.closedAt)), by: c.closedBy })}{c.note ? ` — ${c.note}` : ''}</span></span>
                        : m >= current ? <StatusBadge tone="neutral">{t('closures.running')}</StatusBadge> : <StatusBadge tone="warning">{t('closures.open')}</StatusBadge>}
                    </td>
                    <td className="p-2 text-end">
                      {c ? <Button size="sm" variant="outline" leftIcon={<Eye className="size-4" />} onClick={() => setViewing(c)}>{t('closures.view')}</Button>
                        : m < current ? <Can permission={PERMISSIONS.reports.close}><Button size="sm" leftIcon={<Lock className="size-4" />} onClick={() => setClosing(m)}>{t('closures.close')}</Button></Can> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      {closing && <CloseDialog month={closing} monthLabel={docs.monthName(closing)} onClose={() => setClosing(null)} />}
      {viewing && <ViewDialog closure={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function CloseDialog({ month, monthLabel, onClose }: { month: string; monthLabel: string; onClose: () => void }) {
  const { t } = useTranslation('activity');
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  const [note, setNote] = useState('');
  const docs = useActivityDocs();
  const preview = useClosurePreview(month);
  const template = useMemo(() => readClosureTemplate(SECTION_IDS), []);
  const save = useStoreMutation((n: string) => closures.close({ month, ...(n.trim() ? { note: n } : {}) }), {
    successTitle: t('closures.done'),
    onDone: () => { void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'activity') }); onClose(); },
  });
  return (
    <ActionDialog open wide="full" onClose={onClose} title={t('closures.confirmTitle', { month: monthLabel })} description={t('closures.confirmBody')} submitLabel={t('closures.close')} pending={save.isPending} canSubmit={!preview.isPending} onSubmit={() => save.mutate(note)}>
      {preview.data ? <div className="mb-5"><ClosureView closure={withObservations(preview.data, note)} template={template} labels={docs.closureLabels(month, preview.data.closedAt, '')} /></div> : <p className="mb-4 text-sm text-muted-foreground">{t('loading')}</p>}
      {preview.data && pendingExpensesOf(preview.data) > 0 && <p role="alert" className="mb-4 rounded-md bg-warning/10 p-3 text-sm">{t('closures.previewPending', { count: pendingExpensesOf(preview.data) })}</p>}
      <FormField label={t('closures.note')} hint={t('closures.noteHint')}>{(c) => <Textarea {...c} rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

function ViewDialog({ closure, onClose }: { closure: MonthClosure; onClose: () => void }) {
  const { t } = useTranslation('activity');
  const docs = useActivityDocs();
  const template = useMemo(() => readClosureTemplate(SECTION_IDS), []);
  const labels = docs.closureLabels(closure.month, closure.closedAt, closure.closedBy);
  const pdf = (): void => downloadBytes(safeFilename(t('closures.file'), 'pdf', closure.month), buildDocumentPdf(closureBlocks(closure, template, labels), docs.meta(labels.title, labels.title, true)), PDF_MIME);
  return (
    <Dialog open onClose={onClose} title={labels.title} description={labels.closedLine} wide="full"
      footer={<><Button variant="outline" leftIcon={<FileText className="size-4" />} onClick={pdf}>{t('pdf')}</Button><Button onClick={onClose}>{t('closures.closeView')}</Button></>}>
      <p className="mb-3 text-sm text-muted-foreground">{labels.frozen}</p>
      <ClosureView closure={closure} template={template} labels={labels} />
      <p className="mt-4 text-xs text-muted-foreground">{labels.note}</p>
    </Dialog>
  );
}

/** Les parties de la clôture choisies par l'entreprise (modèle), avec les chiffres figés. Une partie à tableau large occupe toute la largeur. */
function ClosureView({ closure, template, labels }: { closure: MonthClosure; template: ClosureTemplate; labels: ClosureLabels }) {
  const blocks = closureBlockList(closure, template, labels);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {blocks.map((b, k) => (
        <section key={k} aria-label={b.heading} className={b.wide ? 'lg:col-span-2' : ''}>
          <h3 className="mb-1 text-sm font-semibold">{b.heading}</h3>
          {b.text ? <p className="whitespace-pre-wrap text-sm">{b.text}</p> : b.empty ? <p className="text-sm text-muted-foreground">{b.empty}</p> : (
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-muted-foreground"><tr>{b.head.map((h, i) => <th key={h + i} scope="col" className={`p-2 ${b.align[i] === 'right' ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
                <tbody>{b.rows.map((r, i) => <tr key={i} className={`border-t border-border ${b.totalRows.includes(i) ? 'bg-surface font-semibold' : ''}`}>{r.map((cell, j) => <td key={j} className={`p-2 ${b.align[j] === 'right' ? 'text-end tabular-nums' : ''}`}>{cell}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          {b.note && <p className="mt-1 text-xs text-muted-foreground">{b.note}</p>}
        </section>
      ))}
    </div>
  );
}
