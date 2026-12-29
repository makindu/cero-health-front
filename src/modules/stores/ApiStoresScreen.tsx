import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { DepositsTab } from '../administration/DepositsTab';
import { ApiInventoriesPanel } from './ApiInventoriesPanel';
import { MotifsAdmin } from './MotifsAdmin';
import { ApiConsumptionPanel, ApiPurchasesPanel } from './ApiStockPanels';
import { ApiTransfersPanel } from './ApiTransfersPanel';
import { StoreRightsPanel } from './StoreRightsPanel';
import { SuppliersAdmin } from './SuppliersAdmin';

/** Un onglet = une permission du catalogue ; le droit exact sur chaque magasin (transfert, comptage…) est vérifié par le serveur. */
const NEEDS: Record<string, string> = {
  stores: 'health.stores.read', transfers: 'health.stores.read', inventories: 'health.stores.read',
  purchases: 'health.stock.purchase', consumption: 'health.stock.consume', suppliers: 'health.stock.suppliers', motifs: 'health.stock.motifs',
};

/** Écran des magasins sur l'API réelle : magasins et droits, transferts, inventaires, achats, consommations, fournisseurs et motifs. */
export function ApiStoresScreen() {
  const { t } = useTranslation('stores');
  const { can } = usePermissions();
  const [motifs, setMotifs] = useState(false);
  const tabs = [
    { id: 'stores', label: t('tabs.stores'), content: <><DepositsTab />{can('health.deposits.manage') && <StoreRightsPanel />}</> },
    { id: 'transfers', label: t('tabs.transfers'), content: <ApiTransfersPanel /> },
    { id: 'inventories', label: t('tabs.inventories'), content: <ApiInventoriesPanel /> },
    { id: 'purchases', label: t('tabs.purchases'), content: <ApiPurchasesPanel canRecord={can('health.stock.purchase')} /> },
    { id: 'consumption', label: t('tabs.consumption'), content: <ApiConsumptionPanel canConsume={can('health.stock.consume')} /> },
    { id: 'suppliers', label: t('tabs.suppliers'), content: <SuppliersAdmin /> },
    { id: 'motifs', label: t('motifs.title'), content: (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{t('motifs.body')}</p>
        <Button onClick={() => setMotifs(true)}>{t('motifs.title')}</Button>
        {motifs && <MotifsAdmin onClose={() => setMotifs(false)} />}
      </div>
    ) },
  ].filter((x) => can(NEEDS[x.id] ?? ''));
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')} />
      {tabs.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('admin.noAccess')}</p> : <Tabs ariaLabel={t('title')} tabs={tabs} />}
    </>
  );
}
