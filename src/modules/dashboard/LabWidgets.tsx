import { ClipboardCheck, FlaskConical, Microscope, Syringe, CircleCheck } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { StatusBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { StatCard, StatGrid } from '@/components/ui/stat-card';
import { useFormatters } from '@/core/i18n/useFormatters';
import { minutesSince } from '@/utils/dates';
import { localDayKey } from '../appointments/scheduling';
import { useLabOrders } from '../laboratory/use-lab';
import { labWatch } from './lab-watch';

function useLabWatch() {
  const orders = useLabOrders();
  const watch = useMemo(() => (orders.data ? labWatch(orders.data, localDayKey(new Date())) : undefined), [orders.data]);
  return { orders, watch };
}

/** Une durée en minutes : « 25 min » ou « 2 h 05 min ». */
function useDuration() {
  const { t } = useTranslation('dashboard');
  return (minutes: number): string => (minutes < 60 ? t('lists.minutes', { count: minutes }) : t('lab.hoursMinutes', { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') }));
}

/** Le parcours des examens, étape par étape : chacun voit où se trouve le travail qui l'attend. */
export function LabPipeline() {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const duration = useDuration();
  const { orders, watch } = useLabWatch();
  if (orders.isPending) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (orders.error) return <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />;
  if (!watch) return null;
  const c = watch.counts;
  return (
    <section aria-label={t('lab.pipelineTitle')} className="space-y-2">
      <StatGrid>
        <StatCard icon={FlaskConical} tone="info" label={t('lab.stage.requested')} value={f.number(c.requested)} to="/laboratory" />
        <StatCard icon={Syringe} label={t('lab.stage.collected')} value={f.number(c.collected)} to="/laboratory" />
        <StatCard icon={Microscope} label={t('lab.stage.inProgress')} value={f.number(c.inProgress)} to="/laboratory" />
        <StatCard icon={ClipboardCheck} tone={c.resultEntered > 0 ? 'warning' : undefined} label={t('lab.stage.resultEntered')} value={f.number(c.resultEntered)} to="/laboratory" />
        <StatCard icon={CircleCheck} tone="success" label={t('lab.validatedToday')} value={f.number(c.validatedToday)} to="/laboratory" />
      </StatGrid>
      {(watch.urgent > 0 || watch.awaitingPayment > 0 || watch.avgMinutes !== null) && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {watch.urgent > 0 && <StatusBadge tone="danger">{t('lab.urgent', { count: watch.urgent })}</StatusBadge>}
          {watch.awaitingPayment > 0 && <StatusBadge tone="warning">{t('lab.awaitingPayment', { count: watch.awaitingPayment })}</StatusBadge>}
          {watch.avgMinutes !== null && <span className="text-muted-foreground">{t('lab.average', { duration: duration(watch.avgMinutes) })}</span>}
        </p>
      )}
    </section>
  );
}

/** Les examens à traiter en premier : urgents d'abord, puis les plus anciens. */
export function LabQueue() {
  const { t } = useTranslation('dashboard');
  const duration = useDuration();
  const { orders, watch } = useLabWatch();
  const rows = watch?.queue ?? [];
  return (
    <Card title={t('lab.queueTitle')} actions={<Link to="/laboratory" className="text-sm font-medium text-primary-ink underline">{t('lists.seeAll')}</Link>}>
      {orders.isPending && <Skeleton className="h-24" />}
      {orders.error && <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />}
      {watch && rows.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('lab.queueNone')}</p>}
      <ul className="divide-y divide-border text-sm">
        {rows.map((v) => (
          <li key={v.order.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">{v.order.patientName}</span>
              <span className="text-xs text-muted-foreground">{v.order.number} · {t(`lab.stage.${v.order.status}`)} · {duration(minutesSince(v.order.requestedAt))}</span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              {v.order.priority === 'urgent' && <StatusBadge tone="danger">{t('lab.urgentOne')}</StatusBadge>}
              {v.order.status === 'requested' && !v.paymentCleared && <StatusBadge tone="warning">{t('lab.unpaid')}</StatusBadge>}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
