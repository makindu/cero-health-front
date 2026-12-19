import { History, LogIn, LogOut } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/forms/controls';
import { SearchInput } from '@/components/forms/search-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { useFormatters } from '@/core/i18n/useFormatters';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { XLSX_MIME, downloadBytes } from '../_shared/export/download';
import { buildXlsx } from '../_shared/export/xlsx';
import { matchesQuery } from '../catalog/catalog-rules';
import type { StoreLot } from './store-rules';
import { PHARMACY_STORE_ID, type StockRow, type StoreOverview } from './store-service';
import { CardDialog, IssueDialog, MOVE_TONE, ReceiveDialog } from './StockDialogs';
import { useItemChoices, useMovements, useStock } from './use-stores';

const PER_PAGE = 15;

export function StockPanel({ overview, storeId, onStore }: { overview: StoreOverview[]; storeId: string; onStore: (id: string) => void }) {
  const { t } = useTranslation('stores');
  const f = useFormatters();
  const stock = useStock(storeId);
  const items = useItemChoices();
  const moves = useMovements(storeId);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [receiving, setReceiving] = useState(false);
  const [issuing, setIssuing] = useState<{ lot: StoreLot; row: StockRow } | null>(null);
  const [card, setCard] = useState<StockRow | null>(null);
  const store = overview.find((o) => o.store.id === storeId)?.store;
  const isPharmacy = storeId === PHARMACY_STORE_ID;
  const day = stock.data?.day ?? '';
  const rows = useMemo(() => (stock.data?.rows ?? []).filter((r) => matchesQuery(search, r.label, r.code, ...r.lots.map((l) => l.lotNumber))), [stock.data, search]);
  const columns: Column<StockRow>[] = [
    { id: 'label', header: t('field.item'), primary: true, cell: (r) => <span className="font-medium">{r.label}{r.code && <span className="ms-2 text-xs text-muted-foreground">{r.code}</span>}</span> },
    { id: 'total', header: t('stock.total'), className: 'text-end tabular-nums', cell: (r) => `${f.number(r.total)} ${r.unit}` },
    { id: 'usable', header: t('stock.usable'), className: 'text-end', cell: (r) => <StatusBadge tone={r.usable === 0 ? 'danger' : r.usable < r.total ? 'warning' : 'success'}>{f.number(r.usable)}</StatusBadge> },
    {
      id: 'lots', header: t('stock.lots'),
      cell: (r) => (
        <ul className="space-y-1 text-xs">
          {r.lots.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2">
              <span>{l.lotNumber} · {f.number(l.quantity)} · {l.expiresAt ? f.date(l.expiresAt) : '—'}</span>
              {l.expiresAt && l.expiresAt < day && <StatusBadge tone="danger">{t('stock.expired')}</StatusBadge>}
              {!isPharmacy && <Can permission={P.stores.move}><Button size="sm" variant="ghost" leftIcon={<LogOut className="size-4" />} onClick={() => setIssuing({ lot: l, row: r })}>{t('stock.issue')}</Button></Can>}
            </li>
          ))}
        </ul>
      ),
    },
    { id: 'card', header: '', className: 'text-end', cell: (r) => <Button size="sm" variant="outline" leftIcon={<History className="size-4" />} onClick={() => setCard(r)}>{t('stock.card')}</Button> },
  ];
  const exportXlsx = (): void => {
    const head = [t('field.item'), t('field.lot'), t('field.quantity'), t('field.expiry')];
    const body = rows.flatMap((r) => r.lots.map((l) => [r.label, l.lotNumber, l.quantity, l.expiresAt ?? '']));
    downloadBytes(`${t('export.stock')}-${store?.code ?? ''}.xlsx`, buildXlsx(t('export.stock'), [head, ...body]), XLSX_MIME);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Select aria-label={t('field.store')} value={storeId} onChange={(e) => { onStore(e.target.value); setPage(1); }}>
          {overview.filter((o) => o.store.active).map((o) => <option key={o.store.id} value={o.store.id}>{o.store.name}</option>)}
        </Select>
        <SearchInput label={t('stock.search')} placeholder={t('stock.search')} value={search} onChange={(v) => { setSearch(v); setPage(1); }} />
        <div className="ms-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportXlsx} disabled={rows.length === 0}>{t('stock.export')}</Button>
          {!isPharmacy && <Can permission={P.stores.move}><Button leftIcon={<LogIn className="size-4" />} onClick={() => setReceiving(true)}>{t('stock.receive')}</Button></Can>}
        </div>
      </div>
      {isPharmacy && <p role="note" className="rounded-md bg-info-soft px-3 py-2 text-sm text-info-ink">{t('stock.pharmacyNote')}</p>}
      <Card>
        <DataTable caption={t('tabs.stock')} columns={columns} rows={rows.slice((page - 1) * PER_PAGE, page * PER_PAGE)} getRowId={(r) => r.itemId} loading={stock.isPending} error={stock.error} onRetry={() => void stock.refetch()} emptyTitle={t('stock.empty')}
          pagination={{ page, perPage: PER_PAGE, total: rows.length, onPageChange: setPage }} />
      </Card>
      {moves.data && moves.data.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer">{t('stock.movements', { count: moves.data.length })}</summary>
          <div className="mt-2 max-h-80 overflow-auto">
            <table className="w-full">
              <caption className="sr-only">{t('stock.movements', { count: moves.data.length })}</caption>
              <thead className="sticky top-0 bg-surface text-muted-foreground"><tr><th className="p-1.5 text-start">{t('card.date')}</th><th className="p-1.5 text-start">{t('card.kind')}</th><th className="p-1.5 text-start">{t('field.item')}</th><th className="p-1.5 text-start">{t('field.lot')}</th><th className="p-1.5 text-end">{t('card.initial')}</th><th className="p-1.5 text-end">{t('card.qty')}</th><th className="p-1.5 text-end">{t('card.after')}</th><th className="p-1.5 text-start">{t('card.by')}</th></tr></thead>
              <tbody>
                {moves.data.slice(0, 50).map((m) => (
                  <tr key={m.id} className="border-t border-border">
                    <td className="p-1.5 whitespace-nowrap">{f.dateTime(m.at)}</td>
                    <td className="p-1.5"><StatusBadge tone={MOVE_TONE[m.kind]}>{t(`kind.${m.kind}`)}</StatusBadge></td>
                    <td className="p-1.5">{(stock.data?.rows ?? []).find((r) => r.itemId === m.itemId)?.label ?? m.itemId}</td>
                    <td className="p-1.5">{m.lotNumber}</td>
                    <td className="p-1.5 text-end tabular-nums text-muted-foreground">{f.number(m.before)}</td>
                    <td className={`p-1.5 text-end tabular-nums ${m.delta < 0 ? 'text-danger-ink' : 'text-success-ink'}`}>{m.delta > 0 ? '+' : ''}{f.number(m.delta)}</td>
                    <td className="p-1.5 text-end font-medium tabular-nums">{f.number(m.after)}</td>
                    <td className="p-1.5">{m.by}{m.ref ? ` · ${m.ref}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {receiving && <ReceiveDialog storeId={storeId} items={items.data ?? []} onClose={() => setReceiving(false)} />}
      {issuing && <IssueDialog storeId={storeId} lot={issuing.lot} label={issuing.row.label} unit={issuing.row.unit} onClose={() => setIssuing(null)} />}
      {card && <CardDialog storeId={storeId} itemId={card.itemId} label={card.label} unit={card.unit} onClose={() => setCard(null)} />}
    </div>
  );
}
