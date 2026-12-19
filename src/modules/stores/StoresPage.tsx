import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/page-header';
import { Tabs } from '@/components/ui/tabs';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { LocalOnly } from '../finance/LocalOnly';
import { InventoryPanel } from './InventoryPanel';
import { StockPanel } from './StockPanel';
import { StoresAdmin } from './StoresAdmin';
import { TransferPanel } from './TransferPanel';
import { PHARMACY_STORE_ID } from './store-service';
import { STORES_AVAILABLE, useStoreList } from './use-stores';

export default function StoresPage() {
  const { t } = useTranslation('stores');
  if (!STORES_AVAILABLE) return <LocalOnly title={t('title')} />;
  return <StoresScreen />;
}

function StoresScreen() {
  const { t } = useTranslation('stores');
  const { can } = usePermissions();
  const list = useStoreList();
  const [storeId, setStoreId] = useState('');
  const overview = list.data ?? [];
  const current = storeId || overview.find((o) => o.store.id !== PHARMACY_STORE_ID && o.store.active)?.store.id || PHARMACY_STORE_ID;
  const tabs = [
    { id: 'stock', label: t('tabs.stock'), content: <StockPanel overview={overview} storeId={current} onStore={setStoreId} /> },
    { id: 'transfers', label: t('tabs.transfers'), content: <TransferPanel overview={overview} /> },
    { id: 'inventories', label: t('tabs.inventories'), content: <InventoryPanel overview={overview} /> },
    { id: 'stores', label: t('tabs.stores'), content: <StoresAdmin overview={overview} /> },
  ].filter((x) => x.id !== 'stores' || can(P.stores.manage) || overview.length > 0);
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')} />
      <Tabs ariaLabel={t('title')} tabs={tabs} />
    </>
  );
}
