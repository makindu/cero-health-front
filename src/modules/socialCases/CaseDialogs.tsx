import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { DateField, Input, Select, Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/badge';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { ActionDialog } from '../finance/ActionDialog';
import { socialCases, type PatientChoice } from './case-service';
import { EMPTY_INVESTIGATION, MIN_REASON, isExpired, type CaseStatus, type Investigation, type Recommendation, type SocialCase } from './case-rules';
import { useCaseMutation, useDecisionOptions, usePatientChoices } from './use-social-cases';

export const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const TONE: Record<CaseStatus, 'info' | 'warning' | 'success' | 'danger' | 'neutral'> = { requested: 'info', investigating: 'warning', approved: 'success', rejected: 'danger', closed: 'neutral' };

export function CaseStatusBadge({ c }: { c: SocialCase }) {
  const { t } = useTranslation('socialCases');
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <StatusBadge tone={TONE[c.status]}>{t(`status.${c.status}`)}</StatusBadge>
      {isExpired(c, today()) && <StatusBadge tone="warning">{t('status.expired')}</StatusBadge>}
    </span>
  );
}

/** Nouvelle demande : le patient (liste fermée, pas de création) et le motif. */
export function RequestDialog({ onClose, fixedPatient }: { onClose: () => void; /** Depuis la fiche d'un patient : le patient est imposé. */ fixedPatient?: { id: string; name: string } }) {
  const { t } = useTranslation('socialCases');
  const patients = usePatientChoices(!fixedPatient);
  const [patientId, setPatientId] = useState(fixedPatient?.id ?? '');
  const [reason, setReason] = useState('');
  const run = useCaseMutation(() => socialCases.request({ patientId, reason }), { successTitle: t('done.requested'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={t('request.title')} description={t('request.hint')} submitLabel={t('request.submit')} pending={run.isPending}
      canSubmit={patientId !== '' && reason.trim().length >= MIN_REASON} dirty={reason !== '' || (!fixedPatient && patientId !== '')} onSubmit={() => run.mutate(undefined)}>
      {fixedPatient ? <p className="text-sm"><span className="text-muted-foreground">{t('request.patient')} : </span><strong>{fixedPatient.name}</strong></p> : <FormField label={t('request.patient')} required>
        {(c) => (
          <Autocomplete<PatientChoice> {...c} items={patients.data ?? []} value={patientId} onChange={(k) => setPatientId(k)} getKey={(p) => p.id} getLabel={(p) => p.fullName}
            getSearch={(p) => `${p.fullName} ${p.fileNumber}`} renderOption={(p) => (<span className="flex flex-col"><span>{p.fullName}</span><span className="text-xs text-muted-foreground">{p.fileNumber}</span></span>)}
            emptyText={t('request.noPatient')} placeholder={t('request.patientPlaceholder')} maxResults={8} />
        )}
      </FormField>}
      <FormField label={t('request.reason')} required hint={t('request.reasonHint', { min: MIN_REASON })}>{(c) => <Textarea {...c} rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

function DecisionDialog({ c, onClose }: { c: SocialCase; onClose: () => void }) {
  const { t } = useTranslation('socialCases');
  const options = useDecisionOptions(true);
  const [outcome, setOutcome] = useState<'approved' | 'rejected'>(c.investigation?.recommendation === 'refuse' ? 'rejected' : 'approved');
  const [note, setNote] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [contractId, setContractId] = useState('');
  const [validFrom, setValidFrom] = useState(today());
  const [validTo, setValidTo] = useState('');
  const category = categoryId || options.data?.defaultCategoryId || '';
  const run = useCaseMutation(() => socialCases.decide(c.id, { outcome, note, categoryId: category, contractId, validFrom, validTo }), { successTitle: t(outcome === 'approved' ? 'done.approved' : 'done.rejected'), onDone: onClose });
  const ok = outcome === 'rejected' ? note.trim() !== '' : category !== '' && contractId !== '' && validFrom !== '' && validTo !== '' && validFrom <= validTo;
  const noContract = options.isSuccess && options.data.contracts.length === 0;
  return (
    <ActionDialog open onClose={onClose} title={t('decision.title', { number: c.number })} description={t('decision.hint', { patient: c.patientName })} submitLabel={t(outcome === 'approved' ? 'decision.approve' : 'decision.reject')}
      tone={outcome === 'approved' ? 'primary' : 'danger'} pending={run.isPending} canSubmit={ok} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('decision.outcome')} required>
        {(f) => (
          <Select {...f} value={outcome} onChange={(e) => setOutcome(e.target.value as 'approved' | 'rejected')}>
            <option value="approved">{t('decision.outcomeApprove')}</option>
            <option value="rejected">{t('decision.outcomeReject')}</option>
          </Select>
        )}
      </FormField>
      {outcome === 'approved' && (
        <>
          <FormField label={t('decision.category')} required hint={t('decision.categoryHint')}>
            {(f) => (<Select {...f} value={category} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">{t('decision.choose')}</option>
              {(options.data?.categories ?? []).map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select>)}
          </FormField>
          <FormField label={t('decision.contract')} required hint={t('decision.contractHint')}>
            {(f) => (<Select {...f} value={contractId} onChange={(e) => setContractId(e.target.value)}>
              <option value="">{t('decision.choose')}</option>
              {(options.data?.contracts ?? []).map((k) => <option key={k.id} value={k.id}>{`${k.organization} — ${k.label}`}</option>)}
            </Select>)}
          </FormField>
          {noContract && <p role="alert" className="text-sm text-warning-ink">{t('decision.noContract')}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('decision.validFrom')} required>{(f) => <DateField {...f} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />}</FormField>
            <FormField label={t('decision.validTo')} required>{(f) => <DateField {...f} value={validTo} min={validFrom} onChange={(e) => setValidTo(e.target.value)} />}</FormField>
          </div>
        </>
      )}
      <FormField label={t(outcome === 'approved' ? 'decision.noteApprove' : 'decision.noteReject')} required={outcome === 'rejected'}>{(f) => <Textarea {...f} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

function CloseDialog({ c, onClose }: { c: SocialCase; onClose: () => void }) {
  const { t } = useTranslation('socialCases');
  const [reason, setReason] = useState('');
  const run = useCaseMutation(() => socialCases.close(c.id, reason), { successTitle: t('done.closed'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} tone="danger" title={t('close.title', { number: c.number })} description={t(c.status === 'approved' ? 'close.hintApproved' : 'close.hintOpen')} submitLabel={t('close.submit')}
      pending={run.isPending} canSubmit={reason.trim() !== ''} onSubmit={() => run.mutate(undefined)}>
      <FormField label={t('close.reason')} required>{(f) => <Textarea {...f} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

const RECOMMENDATIONS: readonly Recommendation[] = ['grant', 'refuse'];

/** Dossier d'un cas : demande, enquête sociale, décision, journal. Les actions proposées dépendent de l'état et des droits. */
export function CaseDialog({ id, cases, onClose }: { id: string; cases: readonly SocialCase[]; onClose: () => void }) {
  const { t } = useTranslation('socialCases');
  const f = useFormatters();
  const c = cases.find((x) => x.id === id);
  const [draft, setDraft] = useState<Investigation | null>(null);
  const [sub, setSub] = useState<'decide' | 'close' | null>(null);
  const start = useCaseMutation(() => socialCases.startInvestigation(id), { successTitle: t('done.started') });
  const saved = c?.investigation ?? EMPTY_INVESTIGATION;
  const form = draft ?? saved;
  const save = useCaseMutation(() => socialCases.saveInvestigation(id, form), { successTitle: t('done.investigationSaved'), onDone: () => setDraft(null) });
  const dirty = useMemo(() => draft !== null && JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);
  if (!c) return null;
  const set = (patch: Partial<Investigation>): void => setDraft({ ...form, ...patch });
  const d = c.decision;
  const editable = c.status === 'investigating';
  const row = (label: string, value: string | undefined) => (value ? <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm">{value}</dd></div> : null);
  return (
    <Dialog open onClose={onClose} wide dirty={dirty} title={`${c.number} — ${c.patientName}`} description={t('detail.requestedOn', { date: f.dateTime(c.requestedAt), by: c.requestedBy })}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('detail.close')}</Button>
          <Can permission={P.socialCases.investigate}>
            {c.status === 'requested' && <Button loading={start.isPending} onClick={() => start.mutate(undefined)}>{t('detail.start')}</Button>}
            {editable && <Button variant="outline" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(undefined)}>{t('detail.saveInvestigation')}</Button>}
          </Can>
          <Can permission={P.socialCases.decide}>
            {editable && <Button disabled={dirty} title={dirty ? t('detail.saveFirst') : undefined} onClick={() => setSub('decide')}>{t('detail.decide')}</Button>}
            {(c.status === 'requested' || c.status === 'investigating' || c.status === 'approved') && <Button variant="danger" onClick={() => setSub('close')}>{t(c.status === 'approved' ? 'detail.endCoverage' : 'detail.withdraw')}</Button>}
          </Can>
        </>
      )}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><CaseStatusBadge c={c} />{c.investigator && <span className="text-xs text-muted-foreground">{t('detail.investigator', { name: c.investigator })}</span>}</div>
        <section aria-labelledby="sc-req"><h3 id="sc-req" className="mb-1 text-sm font-semibold">{t('detail.request')}</h3><p className="whitespace-pre-line text-sm">{c.reason}</p></section>

        <section aria-labelledby="sc-inv" className="space-y-3">
          <h3 id="sc-inv" className="text-sm font-semibold">{t('detail.investigation')}</h3>
          {c.status === 'requested' && <p className="text-sm text-muted-foreground">{t('detail.notStarted')}</p>}
          {c.status !== 'requested' && (editable ? (
            <Can permission={P.socialCases.investigate} fallback={<p className="text-sm text-muted-foreground">{t('detail.inProgress')}</p>}>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t('inv.household')}>{(x) => <Input {...x} value={form.household} maxLength={200} onChange={(e) => set({ household: e.target.value })} />}</FormField>
                <FormField label={t('inv.dependents')}>{(x) => <Input {...x} type="number" min={0} inputMode="numeric" value={form.dependents ?? ''} onChange={(e) => set({ dependents: e.target.value === '' ? null : Number(e.target.value) })} />}</FormField>
                <FormField label={t('inv.income')}>{(x) => <Input {...x} value={form.income} maxLength={200} onChange={(e) => set({ income: e.target.value })} />}</FormField>
                <FormField label={t('inv.housing')}>{(x) => <Input {...x} value={form.housing} maxLength={200} onChange={(e) => set({ housing: e.target.value })} />}</FormField>
                <FormField label={t('inv.observations')} className="sm:col-span-2">{(x) => <Textarea {...x} rows={3} value={form.observations} onChange={(e) => set({ observations: e.target.value })} />}</FormField>
                <FormField label={t('inv.recommendation')} className="sm:col-span-2">
                  {(x) => (<Select {...x} value={form.recommendation} onChange={(e) => set({ recommendation: e.target.value as Recommendation })}>
                    <option value="">{t('decision.choose')}</option>
                    {RECOMMENDATIONS.map((r) => <option key={r} value={r}>{t(`inv.rec.${r}`)}</option>)}
                  </Select>)}
                </FormField>
              </div>
            </Can>
          ) : (
            <dl className="grid gap-3 sm:grid-cols-2">
              {row(t('inv.household'), saved.household)}{row(t('inv.dependents'), saved.dependents === null ? undefined : String(saved.dependents))}{row(t('inv.income'), saved.income)}{row(t('inv.housing'), saved.housing)}
              {row(t('inv.observations'), saved.observations)}{row(t('inv.recommendation'), saved.recommendation ? t(`inv.rec.${saved.recommendation}`) : undefined)}
            </dl>
          ))}
        </section>

        {d && (
          <section aria-labelledby="sc-dec" className="space-y-2">
            <h3 id="sc-dec" className="text-sm font-semibold">{t('detail.decision')}</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              {row(t('detail.decidedBy'), `${d.by} — ${f.dateTime(d.at)}`)}
              {d.outcome === 'approved' && row(t('decision.period'), `${f.date(d.validFrom!)} → ${f.date(d.validTo!)}`)}
              {row(t('detail.note'), d.note)}
            </dl>
            {c.closure && <p className="text-sm text-muted-foreground">{t('detail.closedBy', { by: c.closure.by, date: f.dateTime(c.closure.at), reason: c.closure.reason })}</p>}
          </section>
        )}
        {!d && c.closure && <p className="text-sm text-muted-foreground">{t('detail.closedBy', { by: c.closure.by, date: f.dateTime(c.closure.at), reason: c.closure.reason })}</p>}
        {isExpired(c, today()) && <p role="status" className="rounded-md bg-warning-soft p-2 text-sm text-warning-ink">{t('detail.expiredHint')}</p>}

        <section aria-labelledby="sc-log">
          <h3 id="sc-log" className="mb-1 text-sm font-semibold">{t('detail.log')}</h3>
          <ol className="space-y-1 text-sm">
            {[...c.events].reverse().map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex flex-wrap gap-x-2"><span className="text-muted-foreground">{f.dateTime(e.at)}</span><span className="font-medium">{t(`event.${e.kind}`)}</span><span className="text-muted-foreground">{e.by}</span>{e.note && <span>— {e.note}</span>}</li>
            ))}
          </ol>
        </section>
      </div>
      {sub === 'decide' && <DecisionDialog c={c} onClose={() => setSub(null)} />}
      {sub === 'close' && <CloseDialog c={c} onClose={() => setSub(null)} />}
    </Dialog>
  );
}
