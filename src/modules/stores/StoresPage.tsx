import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/page-header';
import { Tabs } from '@/components/ui/tabs';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { LocalOnly } from '../finance/LocalOnly';
import { referenceFromApi } from '../_shared/reference-data';
import { ApiStoresScreen } from './ApiStoresScreen';
import { ConsumptionPanel } from './ConsumptionPanel';
import { InventoryPanel } from './InventoryPanel';
import { PurchasesPanel } from './PurchasesPanel';
import { StockPanel } from './StockPanel';
import { StoresAdmin } from './StoresAdmin';
import { SuppliersAdmin } from './SuppliersAdmin';
import { TransferPanel } from './TransferPanel';
import { PHARMACY_STORE_ID } from './store-service';
import { STORES_AVAILABLE, useStoreList } from './use-stores';

export default function StoresPage() {
  const { t } = useTranslation('stores');
  if (referenceFromApi()) return <ApiStoresScreen />;
  if (!STORES_AVAILABLE) return <LocalOnly title={t('title')} />;
  return <StoresScreen />;
}

function StoresScreen() {
  const { t } = useTranslation('stores');
  const { can } = usePermissions();
  const list = useStoreList();
  const [storeId, setStoreId] = useState('');
  const overview = list.data ?? [];
  // On ne consulte que les magasins où l'on est affecté (le gestionnaire des magasins les voit tous).
  const mine = overview.filter((o) => o.member && o.store.active);
  const current = mine.find((o) => o.store.id === storeId)?.store.id ?? mine.find((o) => o.store.id !== PHARMACY_STORE_ID)?.store.id ?? mine[0]?.store.id ?? '';
  const tabs = [
    { id: 'stock', label: t('tabs.stock'), content: current === '' ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{list.isPending ? t('admin.loading') : t('admin.noAccess')}</p> : <StockPanel overview={overview} storeId={current} onStore={setStoreId} /> },
    { id: 'purchases', label: t('tabs.purchases'), content: current === '' ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{list.isPending ? t('admin.loading') : t('admin.noAccess')}</p> : <PurchasesPanel overview={overview} storeId={current} onStore={setStoreId} /> },
    { id: 'consumption', label: t('tabs.consumption'), content: <ConsumptionPanel /> },
    { id: 'transfers', label: t('tabs.transfers'), content: <TransferPanel overview={overview} /> },
    { id: 'inventories', label: t('tabs.inventories'), content: <InventoryPanel overview={overview} /> },
    { id: 'stores', label: t('tabs.stores'), content: <StoresAdmin overview={overview} /> },
    { id: 'suppliers', label: t('tabs.suppliers'), content: <SuppliersAdmin /> },
  ].filter((x) => (x.id === 'suppliers' ? can(P.stores.manage) : x.id !== 'stores' || can(P.stores.manage) || overview.length > 0));
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')} />
      <Tabs ariaLabel={t('title')} tabs={tabs} />
    </>
  );
}
