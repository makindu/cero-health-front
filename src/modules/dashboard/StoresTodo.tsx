import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { StatusBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { referenceFromApi } from '../_shared/reference-data';
import { useSupplyList } from '../supply/use-supply';
import { useStoresWatch } from '../stores/use-stores';

interface Row { key: string; label: string; n: number }

function TodoCard({ rows, loading, error, retry }: { rows: Row[] | null; loading: boolean; error: unknown; retry: () => void }) {
  const { t } = useTranslation('dashboard');
  const shown = (rows ?? []).filter((r) => r.n > 0);
  return (
    <Card title={t('storesTodo.title')} actions={<Link to="/stores" className="text-sm font-medium text-primary-ink underline">{t('lists.seeAll')}</Link>}>
      {loading && <Skeleton className="h-24" />}
      {Boolean(error) && <ErrorState error={error} onRetry={retry} />}
      {rows && shown.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('storesTodo.none')}</p>}
      <ul className="divide-y divide-border text-sm">
        {shown.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 py-2">
            <span>{r.label}</span>
            <StatusBadge tone="warning">{r.n}</StatusBadge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Démo locale : transferts à valider ou à réceptionner, inventaires à valider (selon les droits dans chaque magasin). */
function LocalTodo() {
  const { t } = useTranslation('dashboard');
  const watch = useStoresWatch();
  const todo = watch.data?.todo;
  const rows = todo ? ([['toApprove', todo.toApprove], ['toReceive', todo.toReceive], ['toValidateCount', todo.toValidateCount]] as const).map(([key, n]) => ({ key, label: t(`storesTodo.${key}`), n })) : null;
  return <TodoCard rows={rows} loading={watch.isPending} error={watch.error} retry={() => void watch.refetch()} />;
}

/** API : les transferts et inventaires n'existent pas encore ; le travail en attente vient des demandes d'approvisionnement, selon les droits de chacun. */
function ApiTodo() {
  const { t } = useTranslation('dashboard');
  const { can } = usePermissions();
  const list = useSupplyList();
  const count = (status: string): number => (list.data ?? []).filter((r) => r.status === status).length;
  const rows: Row[] | null = list.data ? [
    ...(can(PERMISSIONS.supply.check) ? [{ key: 'toCheckSupply', label: t('storesTodo.toCheckSupply'), n: count('submitted') }] : []),
    ...(can(PERMISSIONS.supply.approve) ? [{ key: 'toApproveSupply', label: t('storesTodo.toApproveSupply'), n: count('checked') }] : []),
    ...(can(PERMISSIONS.supply.receive) ? [{ key: 'toReceiveSupply', label: t('storesTodo.toReceiveSupply'), n: count('approved') }] : []),
  ] : null;
  return <TodoCard rows={rows} loading={list.isPending} error={list.error} retry={() => void list.refetch()} />;
}

/** Ce que l'utilisateur doit faire dans ses magasins, selon ses droits. */
export default function StoresTodo() {
  return referenceFromApi() ? <ApiTodo /> : <LocalTodo />;
}
