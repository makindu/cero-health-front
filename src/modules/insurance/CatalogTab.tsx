import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { FormField } from '@/components/forms/form-field';
import { SearchInput } from '@/components/forms/search-input';
import { Input, Select } from '@/components/forms/controls';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { money as makeMoney } from '@/core/money/money';
import { SERVICE_CATEGORIES, type CatalogItem, type ServiceCategory } from '@/core/pricing/types';
import { usePatientCategories } from '../patients/category-data';
import { TariffImportDialog } from '../tariffs/TariffImportDialog';
import { ActionDialog } from '../finance/ActionDialog';
import { finance } from '../finance/finance';
import { useFinanceMutation, useMoney } from '../finance/use-finance';
import { fromMinor, toMinor } from './Shared';
import { filterCatalog, filterRules, pageSlice, type StatusFilter } from './catalog-filter';
import type { FinanceSnapshot } from './types';

const CATALOG_PER_PAGE = 15;
const GRID_PER_PAGE = 10;

export function CatalogTab({ data }: { data: FinanceSnapshot }) {
  const { t } = useTranslation('finance');
  const money = useMoney();
  const [editing, setEditing] = useState<CatalogItem | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ServiceCategory | 'all'>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<'items' | 'grid'>('items');
  const [gridPage, setGridPage] = useState(1);
  const [gridCategory, setGridCategory] = useState('all');
  const [gridAge, setGridAge] = useState<'all' | 'child' | 'adult'>('all');
  const categories = usePatientCategories();
  const labelOf = (code: string): string => data.catalog.find((i) => i.code === code)?.label ?? code;
  const gridFiltered = useMemo(() => filterRules(data.priceRules, (c) => data.catalog.find((i) => i.code === c)?.label ?? c, { query, categoryId: gridCategory, age: gridAge }), [data.priceRules, data.catalog, query, gridCategory, gridAge]);
  const gridShown = pageSlice(gridFiltered, gridPage, GRID_PER_PAGE);
  const hasGrid = data.priceRules.length > 0;
  const onGrid = hasGrid && view === 'grid';
  const currency = data.catalog[0]?.price.currency ?? 'USD';
  const filtered = useMemo(() => filterCatalog(data.catalog, { query, category, status }), [data.catalog, query, category, status]);
  const shown = pageSlice(filtered, page, CATALOG_PER_PAGE);
  const columns: Column<CatalogItem>[] = [
    { id: 'code', header: t('insurance.catalog.code'), cell: (i) => <code className="text-xs">{i.code}</code> },
    { id: 'label', header: t('detail.item'), cell: (i) => i.label, primary: true },
    { id: 'category', header: t('insurance.catalog.category'), cell: (i) => t(`category.${i.category}`) },
    { id: 'price', header: t('insurance.catalog.price'), cell: (i) => money(i.price.minor, i.price.currency), className: 'text-end tabular-nums' },
    { id: 'active', header: t('columns.status'), cell: (i) => <StatusBadge tone={i.active ? 'success' : 'neutral'}>{i.active ? t('insurance.catalog.active') : t('insurance.catalog.inactive')}</StatusBadge> },
    { id: 'edit', header: '', cell: (i) => <Can permission={P.billing.configure}><Button size="sm" variant="outline" onClick={() => setEditing(i)}>{t('common.edit')}</Button></Can> },
  ];
  const search = (v: string): void => { setQuery(v); setPage(1); setGridPage(1); };
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1"><SearchInput label={t('insurance.catalog.search')} placeholder={t('insurance.catalog.search')} value={query} onChange={search} /></div>
        {onGrid ? (
          <>
            <Select aria-label={t('tariffImport.patientCategory')} className="w-auto" value={gridCategory} onChange={(e) => { setGridCategory(e.target.value); setGridPage(1); }}>
              <option value="all">{t('tariffImport.allPatientCategories')}</option>
              <option value="none">{t('tariffImport.noCategory')}</option>
              {categories.all.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
            <Select aria-label={t('tariffImport.age')} className="w-auto" value={gridAge} onChange={(e) => { setGridAge(e.target.value as 'all' | 'child' | 'adult'); setGridPage(1); }}>
              <option value="all">{t('tariffImport.allAges')}</option>
              <option value="child">{t('tariffImport.ageValue.child')}</option>
              <option value="adult">{t('tariffImport.ageValue.adult')}</option>
            </Select>
          </>
        ) : (
          <>
            <Select aria-label={t('insurance.catalog.category')} className="w-auto" value={category} onChange={(e) => { setCategory(e.target.value as ServiceCategory | 'all'); setPage(1); }}>
              <option value="all">{t('insurance.catalog.allCategories')}</option>
              {SERVICE_CATEGORIES.map((x) => <option key={x} value={x}>{t(`category.${x}`)}</option>)}
            </Select>
            <Select aria-label={t('columns.status')} className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(1); }}>
              <option value="all">{t('insurance.catalog.allStatuses')}</option>
              <option value="active">{t('insurance.catalog.active')}</option>
              <option value="inactive">{t('insurance.catalog.inactive')}</option>
            </Select>
          </>
        )}
        <p className="pb-2 text-sm text-muted-foreground" role="status">{onGrid ? t('insurance.catalog.count', { count: gridFiltered.length, total: data.priceRules.length }) : t('insurance.catalog.count', { count: filtered.length, total: data.catalog.length })}</p>
        <Can permission={P.billing.configure}>
          <div className="ms-auto flex flex-wrap gap-2">
            <Button variant="outline" leftIcon={<Upload className="size-4" />} onClick={() => setImporting(true)}>{t('tariffImport.open')}</Button>
            <Button onClick={() => setEditing('new')}>{t('insurance.catalog.add')}</Button>
          </div>
        </Can>
      </div>
      {hasGrid && (
        <div className="mb-3 inline-flex gap-1 rounded-card border border-border bg-card p-1" role="group" aria-label={t('insurance.catalog.view.label')}>
          <Button type="button" size="sm" variant={onGrid ? 'outline' : 'primary'} aria-pressed={!onGrid} onClick={() => setView('items')}>{t('insurance.catalog.view.items', { count: data.catalog.length })}</Button>
          <Button type="button" size="sm" variant={onGrid ? 'primary' : 'outline'} aria-pressed={onGrid} onClick={() => setView('grid')}>{t('insurance.catalog.view.grid', { count: data.priceRules.length })}</Button>
        </div>
      )}
      {onGrid ? (
        <>
          <p className="mb-2 text-xs text-muted-foreground">{t('tariffImport.gridHint')}</p>
          <DataTable caption={t('tariffImport.gridTitle')} getRowId={(r) => r.id} rows={gridShown.rows} emptyTitle={t('insurance.catalog.noMatch')}
            pagination={{ page: gridShown.page, perPage: GRID_PER_PAGE, total: gridFiltered.length, onPageChange: setGridPage }}
            columns={[
              { id: 'item', header: t('detail.item'), cell: (r) => labelOf(r.itemCode), primary: true },
              { id: 'cat', header: t('tariffImport.patientCategory'), cell: (r) => (r.categoryId ? categories.byId.get(r.categoryId)?.label ?? r.categoryId : t('tariffImport.all')) },
              { id: 'age', header: t('tariffImport.age'), cell: (r) => (r.age ? t(`tariffImport.ageValue.${r.age}`) : t('tariffImport.all')) },
              { id: 'price', header: t('insurance.catalog.price'), cell: (r) => money(r.price, currency), className: 'text-end tabular-nums' },
              { id: 'period', header: t('tariffImport.validity'), cell: (r) => (r.validTo ? t('tariffImport.fromTo', { from: r.validFrom, to: r.validTo }) : t('tariffImport.from', { from: r.validFrom })) },
            ]} />
        </>
      ) : (
        <>
          <DataTable caption={t('insurance.tabs.catalog')} columns={columns} rows={shown.rows} getRowId={(i) => i.id} emptyTitle={t('insurance.catalog.noMatch')}
            pagination={{ page: shown.page, perPage: CATALOG_PER_PAGE, total: filtered.length, onPageChange: setPage }} />
          <p className="mt-2 text-xs text-muted-foreground">{t('insurance.catalog.hint')}</p>
        </>
      )}
      {importing && <TariffImportDialog existing={data.catalog} today={data.day} onClose={() => setImporting(false)} />}
      {editing && <CatalogForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} currency={currency} onClose={() => setEditing(null)} />}
    </>
  );
}

function CatalogForm({ initial, currency, onClose }: { initial: CatalogItem | null; currency: string; onClose: () => void }) {
  const { t } = useTranslation('finance');
  const [v, setV] = useState({ code: initial?.code ?? '', label: initial?.label ?? '', category: initial?.category ?? ('consultation' as ServiceCategory), price: fromMinor(initial?.price.minor), active: initial?.active ?? true });
  const save = useFinanceMutation(finance.saveCatalogItem, { successTitle: t('done.saved'), onDone: onClose });
  const ok = v.code.trim().length >= 2 && v.label.trim().length >= 2 && Number(v.price.replace(',', '.')) >= 0 && v.price.trim() !== '';
  return (
    <ActionDialog open onClose={onClose} title={initial ? t('insurance.catalog.edit') : t('insurance.catalog.add')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={ok}
      onSubmit={() => save.mutate({ id: initial?.id ?? `cat-${globalThis.crypto.randomUUID().slice(0, 8)}`, code: v.code.trim().toUpperCase(), label: v.label.trim(), category: v.category, price: makeMoney(toMinor(v.price), currency), active: v.active })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('insurance.catalog.code')} required hint={initial ? t('insurance.catalog.codeHint') : undefined}>{(c) => <Input {...c} disabled={Boolean(initial)} value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} />}</FormField>
        <FormField label={t('insurance.catalog.category')}>{(c) => <Select {...c} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as ServiceCategory })}>{SERVICE_CATEGORIES.map((x) => <option key={x} value={x}>{t(`category.${x}`)}</option>)}</Select>}</FormField>
      </div>
      <FormField label={t('detail.item')} required>{(c) => <Input {...c} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} />}</FormField>
      <FormField label={t('insurance.catalog.price')} required>{(c) => <Input {...c} inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} />}</FormField>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />{t('insurance.catalog.active')}</label>
    </ActionDialog>
  );
}
