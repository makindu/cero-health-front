import { BedDouble, CalendarClock, FlaskConical, HeartPulse, Pill, Receipt, type LucideIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { StatCard, StatGrid } from '@/components/ui/stat-card';
import { queryKeys } from '@/core/api';
import { useFormatters } from '@/core/i18n/useFormatters';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { usePreferences } from '@/core/preferences/preferences-store';
import { DemoNotice } from '../_shared/demo-notice';
import { dashboardService, type DashboardSummary } from './data';
import { isWardDesk } from './desks';

interface Tile {
  key: keyof DashboardSummary | 'beds';
  icon: LucideIcon;
  to: string;
  permission: string;
  tone?: 'warning' | 'danger' | 'info' | 'success';
}

const TILES: readonly Tile[] = [
  { key: 'appointmentsToday', icon: CalendarClock, to: '/appointments', permission: PERMISSIONS.appointments.view, tone: 'info' },
  { key: 'waitingNow', icon: HeartPulse, to: '/nursing', permission: PERMISSIONS.nursing.view, tone: 'warning' },
  { key: 'beds', icon: BedDouble, to: '/hospitalization', permission: PERMISSIONS.hospitalization.view },
  { key: 'pendingLabOrders', icon: FlaskConical, to: '/laboratory', permission: PERMISSIONS.laboratory.view },
  { key: 'toDispense', icon: Pill, to: '/pharmacy', permission: PERMISSIONS.pharmacy.view },
  { key: 'unpaidInvoices', icon: Receipt, to: '/billing', permission: PERMISSIONS.billing.view, tone: 'danger' },
];

/** Compteurs du jour : une seule requête, limitée aux compteurs que le compte a le droit de voir. */
export default function StatTiles() {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const { can } = usePermissions();
  const { activeFacilityId } = usePreferences();
  const scope = { appointments: can(PERMISSIONS.appointments.view), nursing: can(PERMISSIONS.nursing.view) };
  const query = useQuery({
    queryKey: queryKeys.scoped(activeFacilityId, 'dashboard', `${Number(scope.appointments)}${Number(scope.nursing)}`),
    queryFn: () => dashboardService.get(scope),
    staleTime: 30_000,
  });
  if (query.isPending) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const s = query.data.summary;
  // Responsable hospitalisation : ni factures impayées (donnée financière) ni file de triage.
  const hiddenForDesk = isWardDesk(can) ? new Set<Tile['key']>(['unpaidInvoices', 'waitingNow']) : new Set<Tile['key']>();
  const tiles = TILES.filter((tile) => !hiddenForDesk.has(tile.key) && can(tile.permission) && (tile.key === 'beds' ? s.bedsOccupied !== undefined : s[tile.key] !== undefined));
  return (
    <>
      {query.data.isDemo && <DemoNotice endpoint="/health/reports/dashboard" />}
      {tiles.length > 0 && (
        <StatGrid>
          {tiles.map((tile) => {
            const value = tile.key === 'beds' ? `${f.number(s.bedsOccupied ?? 0)} / ${f.number(s.bedsTotal ?? 0)}` : f.number(s[tile.key] ?? 0);
            return <StatCard key={tile.key} icon={tile.icon} tone={tile.tone} label={t(`tiles.${tile.key}`)} value={value} to={tile.to} />;
          })}
        </StatGrid>
      )}
    </>
  );
}
