import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { StatusBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useStoresWatch } from '../stores/use-stores';

/** Ce que l'utilisateur doit faire dans ses magasins, selon ses droits : transferts à valider ou à réceptionner, inventaires à valider. */
export default function StoresTodo() {
  const { t } = useTranslation('dashboard');
  const watch = useStoresWatch();
  const todo = watch.data?.todo;
  const rows = todo ? ([['toApprove', todo.toApprove], ['toReceive', todo.toReceive], ['toValidateCount', todo.toValidateCount]] as const).filter(([, n]) => n > 0) : [];
  return (
    <Card title={t('storesTodo.title')} actions={<Link to="/stores" className="text-sm font-medium text-primary-ink underline">{t('lists.seeAll')}</Link>}>
      {watch.isPending && <Skeleton className="h-24" />}
      {watch.error && <ErrorState error={watch.error} onRetry={() => void watch.refetch()} />}
      {todo && rows.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('storesTodo.none')}</p>}
      <ul className="divide-y divide-border text-sm">
        {rows.map(([key, n]) => (
          <li key={key} className="flex items-center justify-between gap-3 py-2">
            <span>{t(`storesTodo.${key}`)}</span>
            <StatusBadge tone="warning">{n}</StatusBadge>
          </li>
        ))}
      </ul>
    </Card>
  );
}
