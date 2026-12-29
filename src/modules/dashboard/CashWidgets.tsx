import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { StatusBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { decimalsOf } from '@/core/money/money';
import { useFormatters } from '@/core/i18n/useFormatters';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { useFinanceWatch } from '../finance/use-finance';
import type { Amounts } from '../finance/finance-watch';

const seeAll = (to: string, label: string) => <Link to={to} className="text-sm font-medium text-primary-ink underline">{label}</Link>;

/** « 120,00 USD + 5 000,00 CDF » : une devise par ligne, jamais additionnées entre elles. */
function useAmounts() {
  const f = useFormatters();
  const one = (minor: number, currency: string): string => f.currency(minor / 10 ** decimalsOf(currency), currency);
  return { one, many: (a: Amounts): string => Object.entries(a).filter(([, v]) => v !== 0).map(([c, v]) => one(v, c)).join(' + ') || one(0, 'USD') };
}

function State({ query, children }: { query: { isPending: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (query.isPending) return <Skeleton className="h-24" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children}</>;
}

/** Factures que le patient n'a pas (entièrement) payées : les plus anciennes d'abord, avec le crédit autorisé à suivre. */
export function UnpaidInvoices() {
  const { t } = useTranslation('dashboard');
  const money = useAmounts();
  const watch = useFinanceWatch('unpaid');
  const w = watch.data;
  return (
    <Card title={t('cash.unpaidTitle')} actions={seeAll('/billing', t('lists.seeAll'))}>
      <State query={watch}>
        {w && (
          <>
            <p className="text-2xl font-semibold tabular-nums">{money.many(w.unpaid.total)}</p>
            <p className="text-sm text-muted-foreground">{t('cash.unpaidCount', { count: w.unpaid.count })}</p>
            {w.unpaid.partial && <p className="text-xs text-muted-foreground">{t('cash.partial')}</p>}
            {w.unpaid.oldest.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">{t('cash.unpaidNone')}</p>}
            <ul className="mt-2 divide-y divide-border text-sm">
              {w.unpaid.oldest.map((r) => (
                <li key={r.invoiceId} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block truncate font-medium">{r.patientName}</span><span className="text-xs text-muted-foreground">{r.number} · {r.days === 0 ? t('cash.today') : t('cash.daysAgo', { count: r.days })}</span></span>
                  <span className="shrink-0 tabular-nums">{money.one(r.balance, r.currency)}</span>
                </li>
              ))}
            </ul>
            {w.credit.count > 0 && <p className="mt-2 flex items-center justify-between gap-2 text-sm"><span>{t('cash.credit', { count: w.credit.count })}</span><StatusBadge tone="warning">{money.many(w.credit.total)}</StatusBadge></p>}
          </>
        )}
      </State>
    </Card>
  );
}

/** Ce que les assureurs et organismes doivent encore à l'établissement, par organisme, avec les rejets contestés. */
export function InsurerReceivables() {
  const { t } = useTranslation('dashboard');
  const { can } = usePermissions();
  const money = useAmounts();
  const watch = useFinanceWatch('insurers');
  const w = watch.data;
  return (
    <Card title={t('cash.insurersTitle')} actions={seeAll('/insurance', t('lists.seeAll'))}>
      <State query={watch}>
        {w && (
          <>
            <p className="text-2xl font-semibold tabular-nums">{money.many(w.insurers.total)}</p>
            {Object.values(w.insurers.disputed).some((v) => v > 0) && <p className="text-sm"><StatusBadge tone="danger">{t('cash.disputed', { amount: money.many(w.insurers.disputed) })}</StatusBadge></p>}
            {w.insurers.rows.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">{t('cash.insurersNone')}</p>}
            <ul className="mt-2 divide-y divide-border text-sm">
              {w.insurers.rows.map((r) => (
                <li key={`${r.organizationId}-${r.currency}`} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block truncate font-medium">{r.name}</span><span className="text-xs text-muted-foreground">{t('cash.invoices', { count: r.invoices })}{r.disputed > 0 ? ` · ${t('cash.disputed', { amount: money.one(r.disputed, r.currency) })}` : ''}</span></span>
                  <span className="shrink-0 tabular-nums">{money.one(r.outstanding, r.currency)}</span>
                </li>
              ))}
            </ul>
            {w.coveragesPending > 0 && can(PERMISSIONS.insurance.validate) && <p className="mt-2 flex items-center justify-between gap-2 text-sm"><span>{t('cash.coveragesPending')}</span><StatusBadge tone="info">{w.coveragesPending}</StatusBadge></p>}
          </>
        )}
      </State>
    </Card>
  );
}

/** Ce qui est entré en caisse aujourd'hui, par mode de paiement (paiements contrepassés exclus), remboursements à part. */
export function CashToday() {
  const { t } = useTranslation('dashboard');
  const money = useAmounts();
  const watch = useFinanceWatch('today');
  const w = watch.data;
  return (
    <Card title={t('cash.todayTitle')} actions={seeAll('/cash', t('lists.seeAll'))}>
      <State query={watch}>
        {w && (
          <>
            <p className="text-2xl font-semibold tabular-nums">{money.many(w.today.total)}</p>
            <p className="text-sm text-muted-foreground">{t('cash.payments', { count: w.today.count })}</p>
            {w.today.received.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">{t('cash.todayNone')}</p>}
            <ul className="mt-2 divide-y divide-border text-sm">
              {w.today.received.map((r) => (
                <li key={`${r.method}-${r.currency}`} className="flex items-center justify-between gap-3 py-2">
                  <span>{t(`cash.method.${r.method}`)}</span>
                  <span className="tabular-nums">{money.one(r.amount, r.currency)}</span>
                </li>
              ))}
            </ul>
            {Object.values(w.today.refunds).some((v) => v > 0) && <p className="mt-2 text-sm text-muted-foreground">{t('cash.refunds', { amount: money.many(w.today.refunds) })}</p>}
          </>
        )}
      </State>
    </Card>
  );
}
