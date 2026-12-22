import { BedDouble, Hammer, LogOut, UserPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { PersonName } from '@/components/ui/avatar';
import { StatusBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useFormatters } from '@/core/i18n/useFormatters';
import { unitById } from '../_shared/reference-data';
import { useAdmissionRequests, useHospitalBoard, useHospRequests } from '../hospitalization/use-hospital';
import { wardLabel } from '../hospitalization/ward';

/** Traducteur de l'espace « hospitalization » dérivé de celui du tableau de bord (un seul espace de noms par fichier). */
const hosp = (t: TFunction) => ((key: string, options?: object) => t(`hospitalization:${key}`, options as never)) as unknown as TFunction;

const seeAll = (label: string) => <Link to="/hospitalization" className="text-sm font-medium text-primary-ink underline">{label}</Link>;

function State({ query, children }: { query: { isPending: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (query.isPending) return <Skeleton className="h-24" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children}</>;
}

interface Awaiting { key: string; patientName: string; detail: string; at: string }

/**
 * Patients que le médecin a décidé d'hospitaliser et qui attendent encore un lit :
 * orientations « hospitalisation » des consultations et demandes validées par le médecin du service.
 */
export function AwaitingAdmission() {
  const { t } = useTranslation('dashboard');
  const th = hosp(t);
  const f = useFormatters();
  const orientations = useAdmissionRequests();
  const requests = useHospRequests();
  const query = {
    isPending: orientations.isPending || requests.isPending,
    error: orientations.error ?? requests.error,
    refetch: () => Promise.all([orientations.refetch(), requests.refetch()]),
  };
  const rows: Awaiting[] = [
    ...(orientations.data ?? []).map((r) => ({
      key: `c-${r.consultationId}`, patientName: r.patientName, at: r.at,
      detail: [r.target, r.practitioner && t('hospital.byDoctor', { name: r.practitioner })].filter(Boolean).join(' · '),
    })),
    ...(requests.data ?? []).filter((r) => r.status === 'approved').map((r) => ({
      key: `r-${r.id}`, patientName: r.patientName, at: r.decidedAt ?? r.requestedAt,
      detail: [unitById(r.careUnitId)?.name ?? wardLabel(th, r.careUnitId), r.decidedBy && t('hospital.approvedBy', { name: r.decidedBy })].filter(Boolean).join(' · '),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const awaitingDecision = (requests.data ?? []).filter((r) => r.status === 'pending').length;
  return (
    <Card title={t('hospital.awaitingTitle')} actions={seeAll(t('lists.seeAll'))}>
      <State query={query}>
        <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums"><UserPlus className="size-5 text-primary-ink" aria-hidden />{rows.length}</p>
        <p className="text-sm text-muted-foreground">{t('hospital.awaitingHint')}</p>
        {rows.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">{t('hospital.awaitingNone')}</p>}
        <ul className="mt-2 divide-y divide-border text-sm">
          {rows.slice(0, 8).map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <PersonName name={r.patientName} size="sm" />
                {r.detail && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{r.detail}</span>}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.at ? f.dateTime(r.at) : ''}</span>
            </li>
          ))}
        </ul>
        {awaitingDecision > 0 && <p className="mt-2 text-sm"><StatusBadge tone="info">{t('hospital.awaitingDecision', { count: awaitingDecision })}</StatusBadge></p>}
      </State>
    </Card>
  );
}

/** Lits en maintenance : rappel des travaux à terminer pour rendre les lits disponibles. */
export function BedsInMaintenance() {
  const { t } = useTranslation('dashboard');
  const th = hosp(t);
  const board = useHospitalBoard();
  const beds = (board.data?.beds ?? []).filter((v) => v.bed.status === 'maintenance');
  const cleaning = (board.data?.beds ?? []).filter((v) => v.bed.status === 'cleaning').length;
  return (
    <Card title={t('hospital.maintenanceTitle')} actions={seeAll(t('lists.seeAll'))}>
      <State query={board}>
        <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums"><Hammer className="size-5 text-muted-foreground" aria-hidden />{beds.length}</p>
        <p className="text-sm text-muted-foreground">{beds.length > 0 ? t('hospital.maintenanceReminder') : t('hospital.maintenanceNone')}</p>
        <ul className="mt-2 divide-y divide-border text-sm">
          {beds.slice(0, 8).map((v) => (
            <li key={v.bed.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block font-medium">{t('hospital.bedInRoom', { bed: v.bed.label, room: v.room.code })}</span>
                <span className="block truncate text-xs text-muted-foreground">{wardLabel(th, v.room.ward)}{v.bed.maintenanceReason ? ` · ${v.bed.maintenanceReason}` : ''}</span>
              </span>
              <StatusBadge tone="warning">{th('bedStatus.maintenance')}</StatusBadge>
            </li>
          ))}
        </ul>
        {cleaning > 0 && <p className="mt-2 text-sm"><StatusBadge tone="info">{t('hospital.cleaning', { count: cleaning })}</StatusBadge></p>}
      </State>
    </Card>
  );
}

/** Occupation des lits et sorties demandées par le médecin, à finaliser. */
export function BedOccupancy() {
  const { t } = useTranslation('dashboard');
  const th = hosp(t);
  const f = useFormatters();
  const board = useHospitalBoard();
  const beds = board.data?.beds ?? [];
  const count = (status: string): number => beds.filter((v) => v.bed.status === status).length;
  const discharges = (board.data?.admissions ?? []).filter((a) => a.status === 'dischargePending');
  const STATUSES = ['free', 'occupied', 'cleaning', 'maintenance'] as const;
  return (
    <Card title={t('hospital.occupancyTitle')} actions={seeAll(t('lists.seeAll'))}>
      <State query={board}>
        <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums"><BedDouble className="size-5 text-primary-ink" aria-hidden />{f.number(count('occupied'))} / {f.number(beds.length)}</p>
        <p className="text-sm text-muted-foreground">{t('hospital.occupancyHint')}</p>
        <ul className="mt-2 grid grid-cols-2 gap-2 text-sm">
          {STATUSES.map((s) => (
            <li key={s} className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <span>{th(`bedStatus.${s}`)}</span><span className="font-semibold tabular-nums">{f.number(count(s))}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex items-center gap-2 text-sm font-medium"><LogOut className="size-4" aria-hidden />{t('hospital.discharges', { count: discharges.length })}</p>
        <ul className="divide-y divide-border text-sm">
          {discharges.slice(0, 5).map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2">
              <PersonName name={a.patientName} size="sm" />
              <span className="text-xs text-muted-foreground">{a.number}</span>
            </li>
          ))}
        </ul>
      </State>
    </Card>
  );
}
