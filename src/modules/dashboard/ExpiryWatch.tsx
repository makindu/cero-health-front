import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { StatusBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useFormatters } from '@/core/i18n/useFormatters';
import { isoDay } from '@/utils/dates';
import { daysUntil } from '../_shared/expiry';
import { PHARMACY_STORE_ID } from '../stores/store-service';
import { useStoresWatch } from '../stores/use-stores';

/** Lots périmés ou qui périment bientôt, dans les magasins (et la pharmacie) de l'utilisateur. */
export default function ExpiryWatch() {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const watch = useStoresWatch();
  const day = isoDay(0);
  const e = watch.data?.expiry;
  return (
    <Card title={t('expiry.title')} actions={<Link to="/stores" className="text-sm font-medium text-primary-ink underline">{t('lists.seeAll')}</Link>}>
      {watch.isPending && <Skeleton className="h-24" />}
      {watch.error && <ErrorState error={watch.error} onRetry={() => void watch.refetch()} />}
      {e && e.expired + e.today + e.soon === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('expiry.none')}</p>}
      {e && e.expired + e.today + e.soon > 0 && (
        <>
          <p className="mb-2 flex flex-wrap gap-2 text-xs">
            {e.expired > 0 && <StatusBadge tone="danger">{t('expiry.expired', { count: e.expired })}</StatusBadge>}
            {e.today > 0 && <StatusBadge tone="warning">{t('expiry.today', { count: e.today })}</StatusBadge>}
            {e.soon > 0 && <StatusBadge tone="info">{t('expiry.soon', { count: e.soon })}</StatusBadge>}
          </p>
          <ul className="divide-y divide-border text-sm">
            {e.lots.map((l) => (
              <li key={`${l.storeId}:${l.itemId}:${l.lotNumber}:${l.expiresAt}`} className="flex items-start justify-between gap-3 py-2">
                <Link to={l.storeId === PHARMACY_STORE_ID ? '/pharmacy' : '/stores'} className="min-w-0">
                  <span className="block truncate font-medium">{l.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{l.storeName} · {l.lotNumber} · {f.number(l.quantity)} {l.unit}</span>
                </Link>
                <span className="shrink-0 text-end text-xs">
                  <span className="block text-muted-foreground">{f.date(l.expiresAt)}</span>
                  <StatusBadge tone={l.state === 'expired' ? 'danger' : 'warning'}>{l.state === 'expired' ? t('expiry.badgeExpired') : l.state === 'today' ? t('expiry.badgeToday') : t('expiry.badgeDays', { days: daysUntil(l.expiresAt, day) })}</StatusBadge>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
