import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { Card } from '@/components/ui/card';
import { PersonName } from '@/components/ui/avatar';
import { useFormatters } from '@/core/i18n/useFormatters';
import { minutesSince } from '@/utils/dates';
import { appointmentService } from '../appointments/data';
import { triageService } from '../nursing/data';
import { useResourceList } from '../_shared/use-resource';

function MiniListState({ loading, error, empty, onRetry, emptyLabel }: { loading: boolean; error: unknown; empty: boolean; onRetry: () => void; emptyLabel: string }) {
  if (loading) return <Skeleton className="h-24" />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (empty) return <p className="py-4 text-center text-sm text-muted-foreground">{emptyLabel}</p>;
  return null;
}

export function UpcomingAppointments() {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const list = useResourceList('appointments', appointmentService, {
    page: 1, perPage: 5, search: '', filters: { period: 'today', status: 'confirmed' }, sort: { columnId: 'startsAt', direction: 'asc' },
  });
  const rows = list.data?.rows ?? [];
  return (
    <Card title={t('lists.appointments')} actions={<Link to="/appointments" className="text-sm font-medium text-primary-ink underline">{t('lists.seeAll')}</Link>}>
      <MiniListState loading={list.isPending} error={list.error} empty={rows.length === 0} onRetry={() => void list.refetch()} emptyLabel={t('lists.none')} />
      <ul className="divide-y divide-border text-sm">
        {rows.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 py-2">
            <PersonName name={a.patientName} size="sm" />
            <span className="text-muted-foreground">{f.time(a.startsAt)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function WaitingQueue() {
  const { t } = useTranslation('dashboard');
  const list = useResourceList('triage', triageService, {
    page: 1, perPage: 5, search: '', filters: { status: 'waiting' }, sort: { columnId: 'priority', direction: 'asc' },
  });
  const rows = list.data?.rows ?? [];
  return (
    <Card title={t('lists.queue')} actions={<Link to="/nursing" className="text-sm font-medium text-primary-ink underline">{t('lists.seeAll')}</Link>}>
      <MiniListState loading={list.isPending} error={list.error} empty={rows.length === 0} onRetry={() => void list.refetch()} emptyLabel={t('lists.none')} />
      <ul className="divide-y divide-border text-sm">
        {rows.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-3 py-2">
            <PersonName name={e.patientName} size="sm" />
            <span className="text-muted-foreground">{t('lists.minutes', { count: minutesSince(e.arrivedAt) })}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
