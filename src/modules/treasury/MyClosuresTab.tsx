import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '@/components/feedback/error-state';
import { Skeleton } from '@/components/feedback/spinner';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/core/api/query-client';
import { useFormatters } from '@/core/i18n/useFormatters';
import { usePreferences } from '@/core/preferences/preferences-store';
import { ReceiptPrintDialog, type ReceiptContent } from '../_shared/receipt/ReceiptPrintDialog';
import { apiClosure, type ClosureRecord } from '../billing/closure-api';
import { useMoney } from '../finance/use-finance';

/** « Mes clôtures » : l'historique des clôtures du caissier connecté, avec réimpression du résumé (original, puis DUPLICATA). */
export function MyClosuresTab() {
  const { t } = useTranslation('finance');
  const f = useFormatters();
  const money = useMoney();
  const { activeFacilityId } = usePreferences();
  const [printing, setPrinting] = useState<ClosureRecord | null>(null);
  const q = useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'treasury', 'my-closures'), queryFn: () => apiClosure.list({}) });
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.length === 0) return <p className="text-sm text-muted-foreground">{t('treasury.noClosure', { defaultValue: 'Aucune clôture pour le moment.' })}</p>;

  const gapText = (c: ClosureRecord): string => (c.differenceMinor === 0
    ? t('treasury.noGap')
    : `${c.differenceMinor < 0 ? t('closure.short') : t('closure.over')} ${money(Math.abs(c.differenceMinor), c.currency)}`);

  const content = (c: ClosureRecord): ReceiptContent => ({
    title: t('closure.slipTitle'),
    number: `CL-${c.id}`,
    dateTime: f.dateTime(c.createdAt),
    lines: [
      { label: t('closure.slipDay'), value: f.date(c.date) },
      ...(c.userName ? [{ label: t('closure.slipHolder'), value: c.userName }] : []),
      ...(c.funds.some((x) => x.label) ? [{ label: t('treasury.fund'), value: c.funds.map((x) => x.label).filter(Boolean).join(', ') }] : []),
      { label: t('closure.entries'), value: money(c.entriesMinor, c.currency) },
      { label: t('closure.cash'), value: money(c.cashMinor, c.currency) },
      { label: t('closure.expenses'), value: money(c.expensesMinor, c.currency) },
      { label: t('closure.expected'), value: money(c.expectedMinor, c.currency) },
      ...(c.funds.length > 1 ? c.funds.map((x) => ({ label: `${x.label || t('treasury.fund')}`, value: money(x.countedMinor, c.currency) })) : []),
      { label: t('closure.counted'), value: money(c.countedMinor, c.currency), strong: true },
      { label: t('treasury.gap'), value: gapText(c) },
      ...(c.funds.length > 0 && c.funds.every((x) => x.balanceAfterMinor !== undefined)
        ? [{ label: t('closure.slipBalance'), value: money(c.funds.reduce((s, x) => s + (x.balanceAfterMinor ?? 0), 0), c.currency), strong: true }]
        : []),
      ...(c.note ? [{ label: t('closure.slipNote'), value: c.note }] : []),
    ],
    footer: t('closure.slipSign'),
  });

  return (
    <>
      <ul className="divide-y">
        {q.data.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>{f.date(c.date)} · {c.currency}</span>
            <span className="flex items-center gap-3">
              <span className="tabular-nums">{money(c.countedMinor, c.currency)} <span className="text-xs text-muted-foreground">({gapText(c)})</span></span>
              <Button size="sm" variant="outline" onClick={() => setPrinting(c)}>{t('treasury.printSlip')}</Button>
            </span>
          </li>
        ))}
      </ul>
      {printing && <ReceiptPrintDialog kind="closure" id={printing.id} content={content(printing)} reprint onClose={() => setPrinting(null)} />}
    </>
  );
}
