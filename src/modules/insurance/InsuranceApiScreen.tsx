import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FileText, Mail, Printer } from 'lucide-react';
import { DateField, Input, Select, Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { useToast } from '@/components/feedback/toast';
import { PageHeader } from '@/components/layout/page-header';
import { DataTable, type Column } from '@/components/tables/data-table';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs } from '@/components/ui/tabs';
import { PersonName } from '@/components/ui/avatar';
import { ApiError } from '@/core/api';
import { queryKeys } from '@/core/api/query-client';
import { useFormatters } from '@/core/i18n/useFormatters';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { usePreferences } from '@/core/preferences/preferences-store';
import { ContractsApiTab, CoveragesApiTab, SubscriptionsApiTab } from './InsuranceApiTabs';
import { ActionDialog } from '../finance/ActionDialog';
import { ReceiptPrintDialog, type ReceiptContent } from '../_shared/receipt/ReceiptPrintDialog';
import { settlementReceipt } from './settlement-receipt';
import { openStatementPdf } from './statement-pdf';
import { useMoney } from '../finance/use-finance';
import { checkAmount, dayOf } from '../billing/billing-rules';
import {
  ORG_KINDS, ORG_STATUSES, PAYMENT_METHODS, SETTLE_MODES, apiInsurance, isOpenDue,
  type ApiOrganization, type Due, type OrgKind, type OrgStatus, type PaymentMethod, type SettleMode,
} from './insurance-api';
import type { StatementKind } from './insurance-api';

const SETTLE_CODE = 'health.insurance.settle';
const METHOD_LABEL: Record<string, string> = { transfer: 'Virement', cash: 'Espèces', mobile_money: 'Mobile money', card: 'Carte' };
const MAIL_LABEL: Record<string, string> = { queued: 'En cours d\'envoi', sent: 'Envoyé', failed: 'Échec : à renvoyer' };
const KIND_LABEL: Record<string, string> = { insurer: 'Assureur', mutuelle: 'Mutuelle', company: 'Entreprise', institution: 'Institution', other: 'Autre' };
const STATUS_LABEL: Record<string, string> = { active: 'Actif', suspended: 'Suspendu', inactive: 'Inactif' };
const MODE_LABEL: Record<string, string> = { oldest: 'Les plus anciennes d\'abord', member: 'Un adhérent précis', proportional: 'Proportionnel' };
const DUE_LABEL: Record<string, string> = { open: 'Ouverte', partial: 'Réglée en partie', settled: 'Réglée', rejected: 'Rejetée', closed: 'Clôturée', cancelled: 'Annulée' };
const DUE_TONE: Record<string, 'info' | 'warning' | 'success' | 'danger' | 'neutral'> = { open: 'info', partial: 'warning', settled: 'success', rejected: 'danger', closed: 'neutral', cancelled: 'neutral' };

/** Assurance en mode API : organismes payeurs, créances sur les factures, règlements reçus et rejets. */
export function InsuranceApiScreen() {
  const { t } = useTranslation('finance');
  const { can } = usePermissions();
  // Qui peut seulement consulter ne voit que les couvertures : créances et règlements (finance), référentiels demandent leur droit (le catalogue des actes est dans l'écran Catalogues).
  const finance = can(P.insurance.finance);
  const manage = can(P.insurance.manage);
  return (
    <>
      <PageHeader title={t('insurance.title')} description={t('apiInsurance.subtitle', { defaultValue: 'Organismes payeurs, créances sur les factures, règlements reçus et rejets' })} />
      <Tabs ariaLabel={t('insurance.title')} tabs={[
        ...(finance ? [{ id: 'receivables', label: t('apiInsurance.receivables', { defaultValue: 'Créances et règlements' }), content: <Receivables /> }] : []),
        { id: 'coverages', label: t('insurance.tabs.coverages'), content: <Coverages /> },
        ...(manage ? [
          { id: 'organizations', label: t('insurance.tabs.organizations'), content: <Organizations /> },
          { id: 'contracts', label: t('insurance.tabs.contracts'), content: <Contracts /> },
          { id: 'subscriptions', label: t('insurance.tabs.subscriptions'), content: <SubscriptionsApiTab /> },
        ] : []),
      ]} />
    </>
  );
}

function Coverages() {
  const orgs = useOrganizations();
  return <CoveragesApiTab organizations={orgs.data ?? []} />;
}

function Contracts() {
  const orgs = useOrganizations();
  return <ContractsApiTab organizations={orgs.data ?? []} />;
}

function useFail(): (error: unknown) => void {
  const { t } = useTranslation('finance');
  const toast = useToast();
  return (error) => toast({ tone: 'danger', title: error instanceof ApiError ? error.message : t('module.saveFailed'), description: error instanceof ApiError ? undefined : t('module.saveFailedHint') });
}

function useOrganizations() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'insurance', 'organizations'), queryFn: () => apiInsurance.organizations() });
}

// ------------------------------------------------------------------ organismes

function Organizations() {
  const { t } = useTranslation('finance');
  const { can } = usePermissions();
  const orgs = useOrganizations();
  const [editing, setEditing] = useState<ApiOrganization | 'new' | null>(null);
  const canManage = can(P.insurance.manage);
  const columns: Column<ApiOrganization>[] = [
    { id: 'name', header: t('insurance.org.name'), cell: (o) => o.name, primary: true },
    { id: 'code', header: t('insurance.org.code'), cell: (o) => o.code },
    { id: 'kind', header: t('insurance.org.kind'), cell: (o) => t(`insurance.orgKind.${o.kind}`, { defaultValue: KIND_LABEL[o.kind] ?? o.kind }) },
    { id: 'status', header: t('columns.status'), cell: (o) => <StatusBadge tone={o.status === 'active' ? 'success' : 'neutral'}>{t(`insurance.orgStatus.${o.status}`, { defaultValue: STATUS_LABEL[o.status] ?? o.status })}</StatusBadge> },
    { id: 'contact', header: t('insurance.org.contact'), cell: (o) => o.contactPerson },
    ...(canManage ? [{ id: 'edit', header: '', cell: (o: ApiOrganization) => <Button size="sm" variant="outline" onClick={() => setEditing(o)}>{t('common.edit')}</Button> }] : []),
  ];
  return (
    <div className="space-y-3">
      {canManage && <div className="flex justify-end"><Button onClick={() => setEditing('new')}>{t('insurance.org.add')}</Button></div>}
      <DataTable caption={t('insurance.tabs.organizations')} columns={columns} rows={orgs.data ?? []} getRowId={(o) => o.id}
        loading={orgs.isPending} error={orgs.error} onRetry={() => void orgs.refetch()} />
      {editing && <OrgForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function OrgForm({ initial, onClose }: { initial: ApiOrganization | null; onClose: () => void }) {
  const { t } = useTranslation('finance');
  const toast = useToast();
  const fail = useFail();
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  const [v, setV] = useState({
    code: initial?.code ?? '', name: initial?.name ?? '', kind: (initial?.kind ?? 'insurer') as OrgKind, contactPerson: initial?.contactPerson ?? '', phone: initial?.phone ?? '',
    email: initial?.email ?? '', status: (initial?.status ?? 'active') as OrgStatus, validFrom: initial?.validFrom || dayOf(new Date()), validTo: initial?.validTo ?? '', conditions: initial?.conditions ?? '',
  });
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => setV({ ...v, [k]: value });
  const save = useMutation({
    mutationFn: () => apiInsurance.saveOrganization(initial?.id ?? null, v),
    onSuccess: () => { toast({ tone: 'success', title: t('done.saved') }); void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'insurance') }); onClose(); },
    onError: fail,
  });
  const codeOk = initial !== null || /^[A-Za-z0-9-]{2,20}$/.test(v.code.trim());
  const ok = v.name.trim().length >= 2 && codeOk && /^\d{4}-\d{2}-\d{2}$/.test(v.validFrom);
  return (
    <ActionDialog open onClose={onClose} title={initial ? t('insurance.org.edit') : t('insurance.org.add')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={ok} onSubmit={() => save.mutate()}>
      <FormField label={t('insurance.org.name')} required>{(c) => <Input {...c} value={v.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />}</FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('insurance.org.code')} required hint={initial ? t('apiInsurance.codeFixed', { defaultValue: 'Le code ne change plus après la création.' }) : undefined}>
          {(c) => <Input {...c} value={v.code} maxLength={20} disabled={initial !== null} onChange={(e) => set('code', e.target.value)} />}
        </FormField>
        <FormField label={t('insurance.org.kind')}>{(c) => <Select {...c} value={v.kind} onChange={(e) => set('kind', e.target.value as OrgKind)}>{ORG_KINDS.map((k) => <option key={k} value={k}>{t(`insurance.orgKind.${k}`, { defaultValue: KIND_LABEL[k] })}</option>)}</Select>}</FormField>
        <FormField label={t('insurance.org.contact')}>{(c) => <Input {...c} value={v.contactPerson} maxLength={120} onChange={(e) => set('contactPerson', e.target.value)} />}</FormField>
        <FormField label={t('insurance.org.phone')}>{(c) => <Input {...c} value={v.phone} maxLength={30} onChange={(e) => set('phone', e.target.value)} />}</FormField>
        <FormField label={t('apiInsurance.email', { defaultValue: 'E-mail' })}>{(c) => <Input {...c} type="email" value={v.email} maxLength={120} onChange={(e) => set('email', e.target.value)} />}</FormField>
        {initial && <FormField label={t('columns.status')}>{(c) => <Select {...c} value={v.status} onChange={(e) => set('status', e.target.value as OrgStatus)}>{ORG_STATUSES.map((k) => <option key={k} value={k}>{t(`insurance.orgStatus.${k}`, { defaultValue: STATUS_LABEL[k] })}</option>)}</Select>}</FormField>}
        <FormField label={t('apiInsurance.validFrom', { defaultValue: 'Valable depuis' })} required>{(c) => <DateField {...c} value={v.validFrom} onChange={(e) => set('validFrom', e.target.value)} />}</FormField>
        <FormField label={t('apiInsurance.validTo', { defaultValue: 'Valable jusqu\'au' })}>{(c) => <DateField {...c} value={v.validTo} onChange={(e) => set('validTo', e.target.value)} />}</FormField>
      </div>
      <FormField label={t('apiInsurance.conditions', { defaultValue: 'Conditions' })}>{(c) => <Textarea {...c} value={v.conditions} maxLength={1000} onChange={(e) => set('conditions', e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

// ------------------------------------------------------------------ créances

function Receivables() {
  const { t } = useTranslation('finance');
  const f = useFormatters();
  const money = useMoney();
  const { can } = usePermissions();
  const { activeFacilityId } = usePreferences();
  const orgs = useOrganizations();
  const [orgId, setOrgId] = useState('');
  const [to, setTo] = useState(() => dayOf(new Date()));
  const [from, setFrom] = useState(() => dayOf(new Date(Date.now() - 30 * 86_400_000)));
  const [settling, setSettling] = useState(false);
  const [rejecting, setRejecting] = useState<Due | null>(null);
  const [mailing, setMailing] = useState(false);
  const [kind, setKind] = useState<StatementKind>('synthetic');
  const fail = useFail();
  const [receipt, setReceipt] = useState<{ id: string; content: ReceiptContent; reprint: boolean } | null>(null);
  const receiptFor = (s: { id: string; paidOn: string; mode: string; paymentMethod?: string; reference: string; amountMinor: number; currency: string }, remainingMinor?: number): ReceiptContent => settlementReceipt({
    id: s.id, organizationName: orgName, amountText: money(s.amountMinor, s.currency),
    methodText: t(`apiInsurance.methods.${s.paymentMethod ?? 'transfer'}`, { defaultValue: METHOD_LABEL[s.paymentMethod ?? 'transfer'] ?? '' }),
    modeText: t(`apiInsurance.modes.${s.mode}`, { defaultValue: MODE_LABEL[s.mode] ?? s.mode }), reference: s.reference, paidOnText: s.paidOn, dateTimeText: f.dateTime(new Date()),
    remainingText: remainingMinor === undefined ? undefined : money(remainingMinor, s.currency),
  }, { title: t('apiInsurance.receiptTitle', { defaultValue: 'Reçu de règlement' }), organization: t('apiInsurance.organization', { defaultValue: 'Organisme' }), patient: t('columns.patient'), amount: t('apiInsurance.receiptAmount', { defaultValue: 'Montant reçu' }), method: t('apiInsurance.paymentMethod', { defaultValue: 'Mode de paiement' }), mode: t('apiInsurance.mode', { defaultValue: 'Répartition' }), reference: t('apiInsurance.reference', { defaultValue: 'Référence' }), paidOn: t('apiInsurance.paidOn', { defaultValue: 'Reçu le' }), remaining: t('apiInsurance.outstanding', { defaultValue: 'Reste dû' }), footer: t('apiInsurance.receiptFooter', { defaultValue: 'Merci.' }) });
  const canSettle = can(SETTLE_CODE);
  const selected = orgId || orgs.data?.[0]?.id || '';
  const orgName = orgs.data?.find((o) => o.id === selected)?.name ?? '';
  const periodOk = from !== '' && to !== '' && from <= to;

  const statement = useQuery({
    queryKey: queryKeys.scoped(activeFacilityId, 'insurance', 'statement', selected, from, to),
    queryFn: () => apiInsurance.statement(selected, from, to),
    enabled: selected !== '' && periodOk,
    placeholderData: keepPreviousData,
  });
  const st = statement.data;
  const columns: Column<Due>[] = [
    { id: 'date', header: t('columns.date', { defaultValue: 'Date' }), cell: (d) => f.dateTime(d.createdAt.includes('T') ? d.createdAt : `${d.createdAt.replace(' ', 'T')}Z`), primary: true },
    { id: 'patient', header: t('columns.patient'), cell: (d) => <PersonName name={d.patientName} strong={false} /> },
    { id: 'amount', header: t('apiInsurance.due', { defaultValue: 'Dû' }), cell: (d) => money(d.amountMinor, d.currency), className: 'text-end tabular-nums' },
    { id: 'settled', header: t('apiInsurance.settled', { defaultValue: 'Réglé' }), cell: (d) => money(d.settledMinor, d.currency), className: 'text-end tabular-nums' },
    { id: 'rejected', header: t('apiInsurance.rejected', { defaultValue: 'Rejeté' }), cell: (d) => money(d.rejectedMinor, d.currency), className: 'text-end tabular-nums' },
    { id: 'outstanding', header: t('apiInsurance.outstanding', { defaultValue: 'Reste dû' }), cell: (d) => money(d.outstandingMinor, d.currency), className: 'text-end tabular-nums' },
    { id: 'status', header: t('columns.status'), cell: (d) => <StatusBadge tone={DUE_TONE[d.status] ?? 'neutral'}>{t(`apiInsurance.dueState.${d.status}`, { defaultValue: DUE_LABEL[d.status] ?? d.status })}</StatusBadge> },
    ...(canSettle ? [{ id: 'reject', header: '', cell: (d: Due) => isOpenDue(d) ? <Button size="sm" variant="outline" onClick={() => setRejecting(d)}>{t('apiInsurance.reject', { defaultValue: 'Rejeter…' })}</Button> : null }] : []),
  ];
  const openDues = useMemo(() => (st?.dues ?? []).filter(isOpenDue), [st]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-sm">{t('apiInsurance.organization', { defaultValue: 'Organisme' })}
          <Select aria-label={t('apiInsurance.organization', { defaultValue: 'Organisme' })} value={selected} onChange={(e) => setOrgId(e.target.value)} className="mt-1 w-64">
            {(orgs.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </label>
        <label className="flex flex-col text-sm">{t('apiInsurance.from', { defaultValue: 'Du' })}<DateField value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1" /></label>
        <label className="flex flex-col text-sm">{t('apiInsurance.to', { defaultValue: 'Au' })}<DateField value={to} min={from} onChange={(e) => setTo(e.target.value)} className="mt-1" /></label>
        <div className="ms-auto flex flex-wrap gap-2">
          <Select aria-label={t('apiInsurance.statementKind', { defaultValue: 'Type de relevé' })} value={kind} onChange={(e) => setKind(e.target.value === 'detailed' ? 'detailed' : 'synthetic')} className="w-44">
            <option value="synthetic">{t('apiInsurance.kindSynthetic', { defaultValue: 'Relevé synthétique' })}</option>
            <option value="detailed">{t('apiInsurance.kindDetailed', { defaultValue: 'Relevé détaillé' })}</option>
          </Select>
          <Button variant="outline" disabled={selected === '' || !periodOk} onClick={() => void openStatementPdf(selected, from, to, kind).catch(fail)}><FileText className="size-4" aria-hidden /> {t('apiInsurance.statementPdf', { defaultValue: 'Relevé PDF' })}</Button>
          <Button variant="outline" disabled={selected === '' || !periodOk} onClick={() => setMailing(true)}><Mail className="size-4" aria-hidden /> {t('apiInsurance.statementMail', { defaultValue: 'Envoyer par e-mail…' })}</Button>
        </div>
        {canSettle && <Button disabled={openDues.length === 0} onClick={() => setSettling(true)}>{t('apiInsurance.settle', { defaultValue: 'Enregistrer un règlement' })}</Button>}
      </div>
      {!periodOk && <p role="alert" className="text-sm text-danger-ink">{t('apiInsurance.badPeriod', { defaultValue: 'La date de début doit précéder la date de fin.' })}</p>}
      {orgs.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('apiInsurance.noOrg', { defaultValue: 'Aucun organisme : créez-en un dans l\'onglet Organismes.' })}</p>}

      {st?.totals.map((c) => (
        <section key={c.currency} aria-label={c.currency}>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border text-sm sm:grid-cols-4">
            {([
              ['apiInsurance.billed', 'Facturé', c.billedMinor, ''],
              ['apiInsurance.settled', 'Réglé', c.settledMinor, 'text-success-ink'],
              ['apiInsurance.rejected', 'Rejeté', c.rejectedMinor, 'text-danger-ink'],
              ['apiInsurance.outstanding', 'Reste dû', c.outstandingMinor, 'text-warning-ink'],
            ] as const).map(([key, label, value, tone]) => (
              <div key={key} className="bg-surface px-3 py-1.5">
                <dt className="text-xs text-muted-foreground">{t(key, { defaultValue: label })}</dt>
                <dd className={`font-semibold tabular-nums ${tone}`}>{money(value, c.currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1 text-xs text-muted-foreground">{t('apiInsurance.outstandingHint', { defaultValue: 'À ce jour, toutes périodes' })}</p>
        </section>
      ))}

      <DataTable caption={t('apiInsurance.duesTitle', { defaultValue: 'Créances de la période' })} columns={columns} rows={st?.dues ?? []} getRowId={(d) => d.id}
        loading={statement.isPending && selected !== '' && periodOk} error={statement.error} onRetry={() => void statement.refetch()}
        emptyTitle={t('apiInsurance.noDues', { defaultValue: 'Aucune créance sur cette période' })} emptyDescription={t('apiInsurance.noDuesHint', { defaultValue: 'Élargissez les dates pour voir les créances plus anciennes.' })} />

      {st && st.settlements.length > 0 && (
        <Card title={t('apiInsurance.settlementsTitle', { defaultValue: 'Règlements reçus' })}>
          <ul className="divide-y divide-border text-sm">
            {st.settlements.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <span>{s.paidOn} · {t(`apiInsurance.modes.${s.mode}`, { defaultValue: MODE_LABEL[s.mode] ?? s.mode })}{s.reference ? ` · ${s.reference}` : ''}</span>
                <span className="flex items-center gap-2"><span className="tabular-nums">{money(s.amountMinor, s.currency)}</span>
                  <Button size="sm" variant="outline" aria-label={t('apiInsurance.receipt', { defaultValue: 'Reçu' })} onClick={() => setReceipt({ id: s.id, content: receiptFor(s), reprint: true })}><Printer className="size-4" aria-hidden /> {t('apiInsurance.receipt', { defaultValue: 'Reçu' })}</Button></span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {settling && st && <SettleDialog orgId={selected} dues={openDues} totals={st.totals} onClose={() => setSettling(false)} onSettled={(s) => setReceipt({ id: s.id, content: receiptFor(s, Math.max(0, (st.totals.find((x) => x.currency === s.currency)?.outstandingMinor ?? 0) - s.amountMinor)), reprint: false })} />}
      {receipt && <ReceiptPrintDialog kind="settlement" id={receipt.id} content={receipt.content} reprint={receipt.reprint} onClose={() => setReceipt(null)} />}
      {mailing && <StatementMailDialog orgId={selected} orgName={orgName} kind={kind} defaultEmail={orgs.data?.find((o) => o.id === selected)?.email ?? ''} from={from} to={to} onClose={() => setMailing(false)} />}
      {rejecting && <RejectDialog due={rejecting} onClose={() => setRejecting(null)} />}
    </div>
  );
}

function useRefreshInsurance(): () => void {
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'insurance') });
    void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'billing') });
  };
}

type SettledInfo = { id: string; paidOn: string; mode: string; paymentMethod: string; reference: string; amountMinor: number; currency: string };

function SettleDialog({ orgId, dues, totals, onClose, onSettled }: { orgId: string; dues: Due[]; totals: { currency: string; outstandingMinor: number }[]; onClose: () => void; onSettled: (s: SettledInfo) => void }) {
  const { t } = useTranslation('finance');
  const money = useMoney();
  const toast = useToast();
  const fail = useFail();
  const refresh = useRefreshInsurance();
  const currencies = totals.filter((c) => c.outstandingMinor > 0);
  const [currency, setCurrency] = useState(currencies[0]?.currency ?? 'USD');
  const [mode, setMode] = useState<SettleMode>('oldest');
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [patientId, setPatientId] = useState('');
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(() => dayOf(new Date()));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [attempt, setAttempt] = useState(() => globalThis.crypto.randomUUID());

  const ofCurrency = dues.filter((d) => d.currency === currency);
  const patients = useMemo(() => {
    const m = new Map<string, { name: string; due: number }>();
    for (const d of ofCurrency) m.set(d.patientId, { name: d.patientName, due: (m.get(d.patientId)?.due ?? 0) + d.outstandingMinor });
    return [...m.entries()].map(([id, p]) => ({ id, ...p }));
  }, [ofCurrency]);
  const patient = patients.find((p) => p.id === patientId);
  const due = mode === 'member' ? (patient?.due ?? 0) : (currencies.find((c) => c.currency === currency)?.outstandingMinor ?? 0);
  const check = checkAmount(amount, currency, due);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) && paidOn <= dayOf(new Date());
  const ok = check.ok && dateOk && (mode !== 'member' || patient !== undefined);

  const settle = useMutation({
    mutationFn: () => apiInsurance.settle(orgId, { amountMinor: check.ok ? check.minor : 0, currency, mode, paymentMethod: method, patientId, reference, paidOn, note }, attempt),
    onSuccess: (r) => { toast({ tone: 'success', title: t('apiInsurance.settleDone', { defaultValue: 'Règlement enregistré' }), description: t('apiInsurance.settleCount', { defaultValue: '{{count}} créance(s) mise(s) à jour', count: r.allocations.length }) }); setAttempt(globalThis.crypto.randomUUID()); refresh(); onClose(); if (check.ok) onSettled({ id: r.settlementId, paidOn, mode, paymentMethod: method, reference: reference.trim(), amountMinor: check.minor, currency }); },
    onError: fail,
  });

  return (
    <ActionDialog open onClose={onClose} title={t('apiInsurance.settle', { defaultValue: 'Enregistrer un règlement' })} submitLabel={t('common.save')} pending={settle.isPending} canSubmit={ok} onSubmit={() => settle.mutate()}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('apiInsurance.currency', { defaultValue: 'Devise' })}>{(c) => <Select {...c} value={currency} disabled={currencies.length <= 1} onChange={(e) => { setCurrency(e.target.value); setPatientId(''); setAmount(''); }}>{currencies.map((x) => <option key={x.currency} value={x.currency}>{x.currency}</option>)}</Select>}</FormField>
        <FormField label={t('apiInsurance.mode', { defaultValue: 'Répartition' })}>{(c) => <Select {...c} value={mode} onChange={(e) => setMode(e.target.value as SettleMode)}>{SETTLE_MODES.map((m) => <option key={m} value={m}>{t(`apiInsurance.modes.${m}`, { defaultValue: MODE_LABEL[m] })}</option>)}</Select>}</FormField>
      </div>
      {mode === 'member' && (
        <FormField label={t('columns.patient')} required>{(c) => <Select {...c} value={patientId} onChange={(e) => setPatientId(e.target.value)}><option value="">—</option>{patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}</FormField>
      )}
      <FormField label={t('form.amount', { currency })} required hint={t('apiInsurance.amountHint', { defaultValue: 'Au plus {{max}}', max: money(due, currency) })}>
        {(c) => <Input {...c} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </FormField>
      <FormField label={t('apiInsurance.paymentMethod', { defaultValue: 'Mode de paiement' })} required>{(c) => <Select {...c} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`apiInsurance.methods.${m}`, { defaultValue: METHOD_LABEL[m] })}</option>)}</Select>}</FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('apiInsurance.paidOn', { defaultValue: 'Reçu le' })} required>{(c) => <DateField {...c} value={paidOn} max={dayOf(new Date())} onChange={(e) => setPaidOn(e.target.value)} />}</FormField>
        <FormField label={t('apiInsurance.reference', { defaultValue: 'Référence' })}>{(c) => <Input {...c} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />}</FormField>
      </div>
      <FormField label={t('apiInsurance.note', { defaultValue: 'Note' })}>{(c) => <Input {...c} value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}

function StatementMailDialog({ orgId, orgName, defaultEmail, from, to, kind: initialKind, onClose }: { orgId: string; orgName: string; defaultEmail: string; from: string; to: string; kind: StatementKind; onClose: () => void }) {
  const { t } = useTranslation('finance');
  const toast = useToast();
  const fail = useFail();
  const [email, setEmail] = useState(defaultEmail);
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState<StatementKind>(initialKind);
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  const f = useFormatters();
  const [attempt, setAttempt] = useState(() => globalThis.crypto.randomUUID());
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const send = useMutation({
    mutationFn: () => apiInsurance.sendStatement(orgId, { from, to, email, message, kind }, attempt),
    onSettled: () => setAttempt(globalThis.crypto.randomUUID()),
    onSuccess: (r) => {
      toast({ tone: 'success', title: t('apiInsurance.statementQueued', { defaultValue: 'Envoi en cours' }), description: t('apiInsurance.statementQueuedHint', { defaultValue: "Le relevé part en arrière-plan vers {{email}}. L'état s'affiche dans cette fenêtre.", email: r.email }) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'insurance', 'statement-mails', orgId) });
    },
    onError: fail,
  });
  const recent = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'insurance', 'statement-mails', orgId), queryFn: () => apiInsurance.statementMails(orgId) });

  return (
    <ActionDialog open onClose={onClose} title={t('apiInsurance.statementMailTitle', { defaultValue: 'Envoyer le relevé par e-mail' })}
      description={t('apiInsurance.statementMailHint', { defaultValue: '{{org}} · du {{from}} au {{to}}. Le PDF est joint au message.', org: orgName, from, to })}
      submitLabel={t('apiInsurance.send', { defaultValue: 'Envoyer' })} pending={send.isPending} canSubmit={ok && !send.isPending} onSubmit={() => send.mutate()}>
      <FormField label={t('apiInsurance.recipient', { defaultValue: 'Destinataire' })} required hint={defaultEmail === '' ? t('apiInsurance.noOrgEmail', { defaultValue: "Cet organisme n'a pas d'adresse enregistrée : saisissez-la." }) : undefined}>
        {(c) => <Input {...c} type="email" value={email} maxLength={190} onChange={(e) => setEmail(e.target.value)} />}
      </FormField>
      <FormField label={t('apiInsurance.statementKind', { defaultValue: 'Type de relevé' })}>
        {(c) => (
          <Select {...c} value={kind} onChange={(e) => setKind(e.target.value === 'detailed' ? 'detailed' : 'synthetic')}>
            <option value="synthetic">{t('apiInsurance.kindSynthetic', { defaultValue: 'Relevé synthétique' })}</option>
            <option value="detailed">{t('apiInsurance.kindDetailed', { defaultValue: 'Relevé détaillé' })}</option>
          </Select>
        )}
      </FormField>
      <FormField label={t('apiInsurance.message', { defaultValue: 'Message (facultatif)' })}>
        {(c) => <Textarea {...c} value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} />}
      </FormField>
      {(recent.data?.length ?? 0) > 0 && (
        <section aria-label={t('apiInsurance.recentMails', { defaultValue: 'Derniers envois' })}>
          <h3 className="mb-1 text-sm font-semibold">{t('apiInsurance.recentMails', { defaultValue: 'Derniers envois' })}</h3>
          <ul className="divide-y divide-border text-sm">
            {recent.data?.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>{f.dateTime(m.createdAt)} · {m.toEmail}</span>
                <StatusBadge tone={m.status === 'sent' ? 'success' : m.status === 'failed' ? 'danger' : 'info'}>{t(`apiInsurance.mailState.${m.status}`, { defaultValue: MAIL_LABEL[m.status] })}</StatusBadge>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ActionDialog>
  );
}

function RejectDialog({ due, onClose }: { due: Due; onClose: () => void }) {
  const { t } = useTranslation('finance');
  const money = useMoney();
  const toast = useToast();
  const fail = useFail();
  const refresh = useRefreshInsurance();
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const check = amount.trim() === '' ? null : checkAmount(amount, due.currency, due.outstandingMinor);
  const ok = reason.trim().length >= 3 && (check === null || check.ok);
  const reject = useMutation({
    mutationFn: () => apiInsurance.reject(due.id, reason, check?.ok ? check.minor : undefined),
    onSuccess: () => { toast({ tone: 'success', title: t('apiInsurance.rejectDone', { defaultValue: 'Créance rejetée' }) }); refresh(); onClose(); },
    onError: fail,
  });
  return (
    <ActionDialog open onClose={onClose} tone="danger" title={t('apiInsurance.rejectTitle', { defaultValue: 'Rejeter la créance' })} description={`${due.patientName} · ${money(due.outstandingMinor, due.currency)}`}
      submitLabel={t('apiInsurance.reject', { defaultValue: 'Rejeter…' })} pending={reject.isPending} canSubmit={ok} onSubmit={() => reject.mutate()}>
      <FormField label={t('form.reason')} required>{(c) => <Textarea {...c} value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} />}</FormField>
      <FormField label={t('form.amount', { currency: due.currency })} hint={t('apiInsurance.rejectHint', { defaultValue: 'Laissez vide pour rejeter tout le reste dû.' })}>
        {(c) => <Input {...c} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </FormField>
    </ActionDialog>
  );
}
