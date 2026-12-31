import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/badge';
import { FormField } from '@/components/forms/form-field';
import { Input, Select, Textarea } from '@/components/forms/controls';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { DescriptionList, DetailSection } from '../_shared/detail-view';
import { ActionDialog } from '../finance/ActionDialog';
import { InvoiceStatusBadge } from '../finance/InvoiceStatusBadge';
import { useMoney } from '../finance/use-finance';
import { lab } from './lab';
import { orderParts, testParts, type LabOrder, type LabResultValue } from './lab-rules';
import { effectiveBounds, evaluate, rangeLabel } from './lab-specs';
import { boundsFor, flagFor } from './lab-ranges';
import type { LabOrderView } from './lab-service';
import { LabStatusBadge } from './LabStatusBadge';
import { useLabMutation } from './use-lab';
import { Avatar } from '@/components/ui/avatar';

type Action = 'exception' | 'collect' | 'cancel' | 'results' | 'amend' | null;

function useAct<I>(fn: (i: I) => Promise<LabOrderView>, title: string, onDone: () => void) {
  return useLabMutation(fn, { successTitle: title, onDone });
}

/** Un champ par paramètre ; l'unité et les valeurs de référence de la fiche de l'examen sont préremplies (modifiables). */
const blank = (order: LabOrder): LabResultValue[] =>
  orderParts(order).map((x) => order.results.find((r) => r.code === x.code) ?? { code: x.code, value: '', unit: x.unit, referenceRange: rangeLabel(x), flag: 'unspecified', comment: '' });

export function LabOrderDetail({ view, onClose }: { view: LabOrderView | undefined; onClose: () => void }) {
  const { t } = useTranslation('laboratory');
  const f = useFormatters();
  const money = useMoney();
  const [action, setAction] = useState<Action>(null);
  const [text, setText] = useState('');
  const [values, setValues] = useState<LabResultValue[]>([]);
  const [remember, setRemember] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const done = (): void => { setAction(null); setText(''); };
  // Les hooks sont appelés dans un ordre fixe, quel que soit l'ordre ouvert.
  const mException = useAct(lab.grantPaymentException, t('done.exception'), done);
  const mCollect = useAct(lab.collect, t('done.collect'), done);
  const mStart = useAct(lab.start, t('done.start'), done);
  const mResults = useAct(lab.enterResults, t('done.results'), done);
  const mReopen = useAct(lab.reopenResults, t('done.reopen'), done);
  const mValidate = useAct(lab.validate, t('done.validate'), done);
  const mAmend = useAct(lab.amend, t('done.amend'), done);
  const mCancel = useAct(lab.cancel, t('done.cancel'), done);
  const mRelease = useAct(lab.release, t('done.release'), () => { done(); setPicked([]); onClose(); });

  if (!view) return <Dialog open={false} onClose={onClose} ariaLabel={t('detail.order')} />;
  const { order, invoice } = view;
  const open = (a: Action): void => { setText(''); setValues(blank(order)); setAction(a); };
  const setVal = (i: number, patch: Partial<LabResultValue>): void => setValues(values.map((v, k) => (k === i ? { ...v, ...patch } : v)));
  const orderId = order.id;
  const parts = orderParts(order);
  // Sur le serveur, l'indicateur normal / anormal est enregistré tel qu'envoyé : il est donc calculé ici, sur la plage réellement retenue.
  const withFlags = (vs: LabResultValue[]): LabResultValue[] => (view.serverSide ? vs.map((v) => flagFor(parts.find((x) => x.code === v.code), v)) : vs);
  const label = (code: string): string => parts.find((x) => x.code === code)?.label ?? code;
  const when = (iso: string): string => f.dateTime(iso);

  return (
    <Dialog open onClose={onClose} title={`${order.number} — ${order.patientName}`} leading={<Avatar name={order.patientName} size="lg" />} description={t('detail.description')}>
      <div className="space-y-5">
        <DetailSection title={t('detail.summary')}>
          <DescriptionList items={[
            { label: t('columns.status'), value: <LabStatusBadge status={order.status} /> },
            { label: t('columns.priority'), value: t(`priority.${order.priority}`) },
            { label: t('detail.requestedBy'), value: `${order.requestedBy} · ${when(order.requestedAt)}` },
            { label: t('detail.consultation'), value: order.consultationId },
            { label: t('create.note'), value: order.clinicalNote },
            { label: t('detail.tests'), value: order.tests.map((x) => x.label).join(', ') },
          ]} />
        </DetailSection>

        {!view.serverSide && <DetailSection title={t('detail.payment')}>
          {invoice ? (
            <DescriptionList items={[
              { label: t('detail.invoice'), value: <span className="inline-flex items-center gap-2">{invoice.invoice.number} <InvoiceStatusBadge status={invoice.status} /></span> },
              { label: t('detail.patientShare'), value: money(invoice.balances.patientDue, invoice.invoice.currency) },
              { label: t('detail.remaining'), value: money(Math.max(0, invoice.balances.patientBalance), invoice.invoice.currency) },
              { label: t('detail.collectGate'), value: <StatusBadge tone={view.paymentCleared ? 'success' : 'warning'}>{t(`payment.${view.paymentState}`)}</StatusBadge> },
            ]} />
          ) : <p className="text-sm text-danger-ink">{t('detail.noInvoice')}</p>}
          {order.released && <p className="rounded-md bg-info-soft p-3 text-sm text-info-ink">{t('detail.releasedNote')}</p>}
          {view.allocation && !view.serverSide && invoice && (
            <div className="space-y-2 rounded-md border border-border p-3">
              <p className="text-sm font-medium">{t('release.title')}</p>
              <p className="text-xs text-muted-foreground">{t('release.hint', { paid: money(view.allocation.paid, invoice.invoice.currency), available: money(view.allocation.available, invoice.invoice.currency) })}</p>
              <ul className="space-y-1">
                {view.allocation.lines.map((l) => (
                  <li key={l.code}>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={picked.includes(l.code)} onChange={(e) => setPicked(e.target.checked ? [...picked, l.code] : picked.filter((c) => c !== l.code))} />
                      <span className="flex-1">{l.label}</span>
                      <span className="tabular-nums text-muted-foreground">{money(l.share, invoice.invoice.currency)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {(() => {
                const cost = view.allocation!.lines.filter((l) => picked.includes(l.code)).reduce((s, l) => s + l.share, 0);
                const over = cost > view.allocation!.available;
                return (
                  <>
                    <p className={over ? 'text-xs text-danger-ink' : 'text-xs text-muted-foreground'}>{over ? t('release.over', { cost: money(cost, invoice.invoice.currency), available: money(view.allocation!.available, invoice.invoice.currency) }) : t('release.selected', { cost: money(cost, invoice.invoice.currency) })}</p>
                    <Can permission={P.laboratory.collect}><Button size="sm" disabled={picked.length === 0 || over} loading={mRelease.isPending} onClick={() => mRelease.mutate({ orderId, codes: picked })}>{t('release.action')}</Button></Can>
                  </>
                );
              })()}
            </div>
          )}
          {order.paymentException && (
            <p className="rounded-md bg-warning-soft p-3 text-sm text-warning-ink">{t('detail.exceptionBy', { by: order.paymentException.by, reason: order.paymentException.reason })}</p>
          )}
          {order.cancellation?.refundPending && <p className="rounded-md bg-warning-soft p-3 text-sm text-warning-ink">{t('detail.refundPending')}</p>}
        </DetailSection>}

        {(order.collected || order.results.length > 0) && (
          <DetailSection title={t('detail.results')}>
            {order.collected && <p className="text-xs text-muted-foreground">{t('detail.collectedBy', { by: order.collected.by, at: when(order.collected.at) })}{order.collected.sampleNote ? ` — ${order.collected.sampleNote}` : ''}</p>}
            {order.results.length > 0 && (
              <table className="w-full text-sm">
                <thead><tr className="text-start text-xs text-muted-foreground"><th className="py-1 text-start">{t('detail.test')}</th><th className="text-start">{t('detail.value')}</th><th className="text-start">{t('detail.reference')}</th><th className="text-start">{t('detail.flag')}</th></tr></thead>
                <tbody>
                  {order.results.map((r) => (
                    <tr key={r.code} className="border-t border-border">
                      <td className="py-1">{label(r.code)}</td>
                      <td className="tabular-nums">{r.value} {r.unit}</td>
                      <td>{r.referenceRange || '—'}</td>
                      <td className={r.flag === 'abnormal' ? 'font-medium text-danger-ink' : undefined}>{t(`flag.${r.flag}`)}{r.direction ? ` ${r.direction === 'high' ? '↑' : '↓'}` : ''}{r.comment ? ` · ${r.comment}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {order.resultsEnteredBy && <p className="text-xs text-muted-foreground">{t('detail.enteredBy', { by: order.resultsEnteredBy.by, at: when(order.resultsEnteredBy.at) })}</p>}
            {order.validation && <p className="text-xs text-muted-foreground">{t('detail.validatedBy', { by: order.validation.by, at: when(order.validation.at) })}</p>}
            {order.amendments.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer">{t('detail.amendments', { count: order.amendments.length })}</summary>
                <ul className="mt-1 space-y-1">
                  {order.amendments.map((a, i) => (
                    <li key={i}>{when(a.at)} · {a.by} · {a.reason} — {t('detail.previous')} : {a.previous.map((p) => `${label(p.code)} ${p.value} ${p.unit}`).join(' ; ')}</li>
                  ))}
                </ul>
              </details>
            )}
          </DetailSection>
        )}

        {order.cancellation && <p className="text-sm">{t('detail.cancelledBy', { by: order.cancellation.by, reason: order.cancellation.reason })}</p>}

        <DetailSection title={t('detail.actions')}>
          <div className="flex flex-wrap gap-2">
            {order.status === 'requested' && (
              <>
                <Can permission={P.laboratory.collect}><Button onClick={() => open('collect')} disabled={!view.paymentCleared}>{t('actions.collect')}</Button></Can>
                {!view.serverSide && !view.paymentCleared && !order.paymentException && <Can permission={P.laboratory.exception}><Button variant="outline" onClick={() => open('exception')}>{t('actions.exception')}</Button></Can>}
                <Can permission={P.laboratory.order}><Button variant="outline" onClick={() => open('cancel')}>{t('actions.cancel')}</Button></Can>
              </>
            )}
            {order.status === 'collected' && <Can permission={P.laboratory.resultsEnter}><Button loading={mStart.isPending} onClick={() => mStart.mutate({ orderId })}>{t('actions.start')}</Button></Can>}
            {order.status === 'inProgress' && <Can permission={P.laboratory.resultsEnter}><Button onClick={() => open('results')}>{t('actions.enter')}</Button></Can>}
            {order.status === 'resultEntered' && (
              <>
                <Can permission={P.laboratory.resultsEnter}><Button variant="outline" loading={mReopen.isPending} onClick={() => mReopen.mutate({ orderId })}>{t('actions.reopen')}</Button></Can>
                <Can permission={P.laboratory.resultsValidate}><Button loading={mValidate.isPending} onClick={() => mValidate.mutate({ orderId })}>{t('actions.validate')}</Button></Can>
              </>
            )}
            {order.status === 'validated' && <Can permission={P.laboratory.resultsValidate}><Button variant="outline" onClick={() => open('amend')}>{t('actions.amend')}</Button></Can>}
          </div>
          {!view.serverSide && !view.paymentCleared && order.status === 'requested' && <p className="text-xs text-muted-foreground">{t('detail.gateHint')}</p>}
        </DetailSection>
      </div>

      <ActionDialog open={action === 'collect'} onClose={() => setAction(null)} title={t('actions.collectTitle')} submitLabel={t('actions.collect')} pending={mCollect.isPending}
        onSubmit={() => mCollect.mutate({ orderId, sampleNote: text })}>
        <FormField label={t('actions.sampleNote')}>{(c) => <Input {...c} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>
      </ActionDialog>
      <ActionDialog open={action === 'exception'} onClose={() => setAction(null)} title={t('actions.exceptionTitle')} description={t('actions.exceptionBody')} submitLabel={t('actions.exception')} pending={mException.isPending} canSubmit={text.trim() !== ''}
        onSubmit={() => mException.mutate({ orderId, reason: text })}>
        <FormField label={t('actions.reason')} required>{(c) => <Textarea {...c} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>
      </ActionDialog>
      <ActionDialog open={action === 'cancel'} onClose={() => setAction(null)} tone="danger" title={t('actions.cancelTitle')} description={t('actions.cancelBody')} submitLabel={t('actions.cancel')} pending={mCancel.isPending} canSubmit={text.trim() !== ''}
        onSubmit={() => mCancel.mutate({ orderId, reason: text })}>
        <FormField label={t('actions.reason')} required>{(c) => <Textarea {...c} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>
      </ActionDialog>
      <ActionDialog open={action === 'results' || action === 'amend'} onClose={() => setAction(null)} title={action === 'amend' ? t('actions.amendTitle') : t('actions.enterTitle')} description={t('actions.enterBody')}
        submitLabel={action === 'amend' ? t('actions.amend') : t('actions.save')} pending={mResults.isPending || mAmend.isPending} canSubmit={action === 'amend' ? text.trim() !== '' && values.every((v) => v.value.trim() !== '') : true}
        onSubmit={() => (action === 'amend' ? mAmend.mutate({ orderId, values: withFlags(values), reason: text }) : mResults.mutate({ orderId, values: withFlags(values), remember: remember && !view.serverSide ? values.filter((v) => v.value.trim() !== '' && (v.unit.trim() !== '' || v.referenceRange.trim() !== '')).map((v) => v.code) : [] }))}>
        {order.tests.map((test) => (
          <div key={test.code} className="space-y-2">
            {testParts(test).length > 1 && <p className="text-sm font-semibold">{test.label}</p>}
            {testParts(test).map((part) => {
              const i = values.findIndex((v) => v.code === part.code);
              const v = values[i];
              if (!v) return null;
              const verdict = v.value.trim() === '' ? undefined : evaluate(v.value, view.serverSide ? boundsFor(part, v.referenceRange) : effectiveBounds(part, v.referenceRange));
              const alt = part.alternatives?.find((a) => a.referenceRange === v.referenceRange);
              return (
                <fieldset key={part.code} className="space-y-2 rounded-md border border-border p-3">
                  <legend className="px-1 text-sm font-medium">{part.label}</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <FormField label={t('detail.value')} error={verdict?.kind === 'notNumber' ? t('entry.notNumber') : undefined}>{(c) => <Input {...c} value={v.value} onChange={(e) => setVal(i, { value: e.target.value })} />}</FormField>
                    <FormField label={t('detail.unit')}>{(c) => <Input {...c} value={v.unit} onChange={(e) => setVal(i, { unit: e.target.value })} />}</FormField>
                    <FormField label={t('detail.reference')} hint={t('entry.referenceHint')}>{(c) => <Input {...c} value={v.referenceRange} onChange={(e) => setVal(i, { referenceRange: e.target.value })} />}</FormField>
                  </div>
                  {part.refLabel && v.referenceRange === rangeLabel(part) && <p className="text-xs text-muted-foreground">{t('entry.rangeApplied', { label: part.refLabel })}</p>}
                  {part.alternatives && part.alternatives.length > 0 && (
                    <FormField label={t('entry.context')} hint={t('entry.contextHint')}>{(c) => (
                      <Select {...c} value={alt?.context ?? ''} onChange={(e) => { const a = part.alternatives?.find((x) => x.context === e.target.value); setVal(i, { referenceRange: a ? a.referenceRange : rangeLabel(part) }); }}>
                        <option value="">{t('entry.contextNone')}</option>
                        {part.alternatives!.map((a) => <option key={a.context} value={a.context}>{a.label || a.context}</option>)}
                      </Select>
                    )}</FormField>
                  )}
                  {verdict?.kind === 'ok' && (
                    <p className={verdict.flag === 'abnormal' ? 'text-sm font-medium text-danger-ink' : 'text-sm text-success-ink'}>
                      {verdict.flag === 'normal' ? t('entry.normal') : t(verdict.direction === 'high' ? 'entry.high' : 'entry.low')}
                    </p>
                  )}
                  {verdict?.kind === 'none' && <p className="text-xs text-muted-foreground">{t('entry.noReference')}</p>}
                  <FormField label={t('detail.comment')}>{(c) => <Input {...c} value={v.comment} onChange={(e) => setVal(i, { comment: e.target.value })} />}</FormField>
                </fieldset>
              );
            })}
          </div>
        ))}
        {action === 'results' && !view.serverSide && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{t('entry.remember')}</label>
        )}
        {action === 'amend' && <FormField label={t('actions.reason')} required>{(c) => <Textarea {...c} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>}
      </ActionDialog>
    </Dialog>
  );
}
