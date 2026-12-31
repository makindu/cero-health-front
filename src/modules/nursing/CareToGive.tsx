import { useQuery } from '@tanstack/react-query';
import { Syringe } from 'lucide-react';
import { Link } from 'react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/components/tables/data-table';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/forms/search-input';
import { matchesQuery } from '../catalog/catalog-rules';
import { queryKeys } from '@/core/api';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { usePreferences } from '@/core/preferences/preferences-store';
import { formatQty } from '@/utils/numbers';
import { ActionFormDialog, type ValidationProblem } from '../_shared/action-form-dialog';
import { consultationRepo } from '../consultations/data';
import { useSetting } from '../settings/app-settings';
import { referenceFromApi } from '../_shared/reference-data';
import { useRxList } from '../prescriptions/use-rx';
import { CARE_EXCEED_KEY, careLines, checkAdministration, type Administration, type CareLine } from './care-rules';
import { careService } from './care-service';
import { ACT_AVAILABLE, useActOrders } from './use-act';

const withUnit = (n: number, unit?: string): string => `${formatQty(n)}${unit ? ` ${unit}` : ''}`;

/**
 * « Soins à donner » (patient ambulatoire) : ce que le médecin a prescrit, ce qui a déjà été donné, ce qu'il reste.
 * Le plafond est BLOQUANT ; les alertes (fréquence, durée) demandent une confirmation. Pas de saisie libre au-delà de l'ordonnance.
 */
export function CareToGive({ patientId }: { patientId: string }) {
  const { t } = useTranslation('nursing');
  const { t: tc } = useTranslation();
  const f = useFormatters();
  const { activeFacilityId } = usePreferences();
  const [target, setTarget] = useState<CareLine | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | 'rx' | 'act'>('all');
  const [onlyRemaining, setOnlyRemaining] = useState(false);
  const [search, setSearch] = useState('');
  const apiMode = referenceFromApi();
  const rxList = useRxList();
  const actOrders = useActOrders(patientId);
  const givenRaw = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'care', 'list', patientId), queryFn: () => careService.list(patientId) });
  // Serveur réel : une prise ne porte que (ordonnance, ligne) ; le libellé et l'unité sont repris de l'ordonnance.
  const given = useMemo(() => ({
    ...givenRaw,
    data: givenRaw.data?.map((a) => {
      if (a.label) return a;
      if (a.kind === 'act') return { ...a, label: actOrders.data?.find((v) => v.order.id === a.rxId)?.order.lines[a.itemIndex]?.label ?? '—' };
      const item = rxList.data?.find((r) => r.id === a.rxId)?.items[a.itemIndex];
      return { ...a, label: item?.label ?? '—', ...(item?.unit ? { unit: item.unit } : {}) };
    }),
  }), [givenRaw, rxList.data, actOrders.data]);

  // Serveur réel : le plafond de l'ordonnance n'est jamais contournable.
  const exceedSetting = useSetting(CARE_EXCEED_KEY, 'false');
  const allowExceed = !apiMode && exceedSetting.data === 'true';
  const consultations = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'consultations', 'care-links'), queryFn: () => consultationRepo.list(), enabled: !apiMode });
  const consultationLink = (id?: string) => {
    const c = id ? consultations.data?.find((x) => x.id === id) : undefined;
    if (!id) return <span className="text-muted-foreground">{t('care.noConsultation')}</span>;
    if (!c) return <Link className="text-primary underline-offset-2 hover:underline" to={`/consultations/${encodeURIComponent(id)}`}>{t('care.openConsultation')}</Link>;
    return <Link className="text-primary underline-offset-2 hover:underline" to={`/consultations/${encodeURIComponent(id)}`}>{f.dateTime(c.date)}</Link>;
  };

  // Un acte n'est proposé à l'infirmier que si sa prescription est active et réglée (assurance d'abord, puis catégorie du patient).
  const clearedActs = useMemo(() => (actOrders.data ?? []).filter((v) => v.cleared && v.order.patientId === patientId).map((v) => v.order), [actOrders.data, patientId]);
  const waitingActs = useMemo(() => (actOrders.data ?? []).filter((v) => v.order.status === 'active' && !v.cleared && v.order.patientId === patientId), [actOrders.data, patientId]);
  const lines = useMemo(() => careLines(rxList.data ?? [], given.data ?? [], patientId, new Date(), clearedActs), [rxList.data, given.data, patientId, clearedActs]);
  const shown = useMemo(
    () => lines.filter((l) => (kindFilter === 'all' || l.kind === kindFilter) && (!onlyRemaining || l.remaining > 0) && matchesQuery(search, l.label, l.rxNumber)),
    [lines, kindFilter, onlyRemaining, search],
  );
  const history = useMemo(() => (given.data ?? []).filter((a) => a.patientId === patientId), [given.data, patientId]);

  const columns: Column<CareLine>[] = [
    { id: 'label', header: t('care.columns.item'), primary: true, cell: (l) => (
      <div>
        <div className="font-medium">{l.label}</div>
        <div className="text-xs text-muted-foreground">{l.kind === 'act' ? t('care.actKind') : t('care.posology', { dosage: l.dosage, frequency: l.frequency, duration: l.duration || '—' })}</div>
      </div>
    ) },
    { id: 'prescribed', header: t('care.columns.prescribed'), cell: (l) => withUnit(l.prescribed, l.unit) },
    { id: 'given', header: t('care.columns.given'), cell: (l) => withUnit(l.given, l.unit) },
    { id: 'remaining', header: t('care.columns.remaining'), cell: (l) => (l.remaining === 0
      ? <StatusBadge tone="success">{t('care.finished')}</StatusBadge>
      : <span className="font-semibold">{withUnit(l.remaining, l.unit)}</span>) },
    { id: 'consultation', header: t('care.columns.consultation'), cell: (l) => consultationLink(l.consultationId) },
    { id: 'last', header: t('care.columns.last'), cell: (l) => (l.lastGivenAt ? f.dateTime(l.lastGivenAt) : '—') },
    { id: 'prescriber', header: t('care.columns.prescriber'), cell: (l) => `${l.prescriber} · ${l.rxNumber}` },
    { id: 'action', header: '', cell: (l) => (
      <Can permission={PERMISSIONS.nursing.record}>
        <Button size="sm" variant="outline" leftIcon={<Syringe className="size-4" />} disabled={l.remaining === 0} onClick={() => setTarget(l)}>{t('care.give')}</Button>
      </Can>
    ) },
  ];

  const historyColumns: Column<Administration>[] = [
    { id: 'when', header: t('care.columns.when'), primary: true, cell: (a) => f.dateTime(a.givenAt) },
    { id: 'item', header: t('care.columns.item'), cell: (a) => a.label },
    { id: 'qty', header: t('care.columns.quantity'), cell: (a) => withUnit(a.quantity, a.unit) },
    { id: 'consultation', header: t('care.columns.consultation'), cell: (a) => consultationLink(a.consultationId) },
    { id: 'by', header: t('care.columns.by'), cell: (a) => a.givenBy },
    { id: 'note', header: t('care.columns.note'), cell: (a) => (
      <div className="space-y-1">
        {a.exceeded && <StatusBadge tone="warning">{t('care.exceededBadge')}</StatusBadge>}
        <div>{a.note ?? '—'}</div>
      </div>
    ) },
  ];

  async function validate(values: Record<string, string>): Promise<ValidationProblem | null> {
    if (!target) return null;
    const check = checkAdministration(target, Number((values.quantity ?? '').replace(',', '.')), new Date(), { allowExceed });
    if (check.blocked) return { message: tc(`business.care.${check.blocked.code}`, check.blocked.params) };
    if (check.warnings.length > 0) {
      return {
        title: t('care.warnTitle'),
        overridable: true,
        message: <ul className="list-disc space-y-1 ps-5">{check.warnings.map((w) => <li key={w.code}>{tc(`business.care.${w.code}`, w.params)}</li>)}</ul>,
      };
    }
    return null;
  }

  return (
    <div className="space-y-6 rounded-card border border-border bg-card p-4 sm:p-6">
      <p className="text-sm text-muted-foreground">{t('care.intro')}</p>
      {ACT_AVAILABLE && waitingActs.length > 0 && (
        <div role="note" className="space-y-1 rounded-md border border-warning bg-warning-soft px-3 py-2 text-sm text-warning-ink">
          <p className="font-medium">{t('care.waitingPayment')}</p>
          <ul className="list-disc ps-5">{waitingActs.map((v) => <li key={v.order.id}>{v.order.number} · {v.order.lines.map((l) => `${l.label} × ${l.quantity}`).join(', ')}</li>)}</ul>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2" role="group" aria-label={t('care.filters.label')}>
        {([['all', lines.length], ['rx', lines.filter((l) => l.kind === 'rx').length], ['act', lines.filter((l) => l.kind === 'act').length]] as const).map(([k, n]) => (
          <Button key={k} type="button" size="sm" variant={kindFilter === k ? 'primary' : 'outline'} aria-pressed={kindFilter === k} onClick={() => setKindFilter(k)}>{t(`care.filters.${k}`)} ({n})</Button>
        ))}
        <Button type="button" size="sm" variant={onlyRemaining ? 'primary' : 'outline'} aria-pressed={onlyRemaining} onClick={() => setOnlyRemaining(!onlyRemaining)}>{t('care.filters.remaining')}</Button>
        <div className="min-w-48 flex-1"><SearchInput label={t('care.filters.search')} placeholder={t('care.filters.search')} value={search} onChange={setSearch} /></div>
      </div>
      <DataTable caption={t('care.title')} columns={columns} rows={shown} getRowId={(l) => l.key} loading={rxList.isPending || given.isPending} error={rxList.error ?? given.error} onRetry={() => { void rxList.refetch(); void given.refetch(); }} emptyTitle={lines.length > 0 ? t('care.filters.noMatch') : t('care.empty')} />
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t('care.history')}</h3>
        <DataTable caption={t('care.history')} columns={historyColumns} rows={history} getRowId={(a) => a.id} emptyTitle={t('care.historyEmpty')} />
      </section>
      <ActionFormDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        invalidate={['care', 'acts']}
        title={target ? t('care.dialogTitle', { label: target.label }) : ''}
        description={target ? t('care.dialogHint', { remaining: withUnit(target.remaining, target.unit), prescribed: withUnit(target.prescribed, target.unit) }) : undefined}
        submitLabel={t('care.submit')}
        successTitle={t('care.saved')}
        overrideLabel={t('care.confirmGive')}
        defaultValues={{ quantity: '1' }}
        fields={[
          { name: 'quantity', label: t('care.quantityLabel'), type: 'number', required: true },
          { name: 'note', label: t('care.noteLabel'), type: 'textarea', span: 2 },
        ]}
        validate={validate}
        execute={async (v) => {
          if (!target) throw new Error('no target');
          const row = await careService.give({ rxId: target.rxId, ...(target.kind === 'act' ? { kind: 'act' as const } : {}), itemIndex: target.itemIndex, quantity: Number((v.quantity ?? '').replace(',', '.')), note: v.note, confirmed: true });
          return { isDemo: false, id: row.id };
        }}
      />
    </div>
  );
}
