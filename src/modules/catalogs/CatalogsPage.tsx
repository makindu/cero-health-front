import { useTranslation } from 'react-i18next';
import { Spinner } from '@/components/feedback/spinner';
import { PageHeader } from '@/components/layout/page-header';
import { Tabs } from '@/components/ui/tabs';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { referenceFromApi } from '../_shared/reference-data';
import { CatalogManager } from '../catalog/CatalogManager';
import { useFinanceSnapshot } from '../finance/use-finance';
import { CatalogTab } from '../insurance/CatalogTab';
import { ServicesCatalogTab } from '../insurance/ServicesCatalogTab';
import { LabCatalogTab } from '../laboratory/LabCatalogTab';

/** Catalogue des actes en mode local (données de démonstration) : l'onglet attend le relevé financier. */
function LocalServicesCatalog() {
  const snap = useFinanceSnapshot();
  return snap.data ? <CatalogTab data={snap.data} /> : <Spinner className="p-6" />;
}

/**
 * Un seul écran pour maintenir les catalogues : chaque onglet apparaît selon SA permission
 * (médicaments et prix, actes et tarifs, examens et prix). Aucun autre écran ne les modifie.
 */
export default function CatalogsPage() {
  const { t } = useTranslation('common');
  const { can } = usePermissions();
  const api = referenceFromApi();
  const tabs = [
    ...(can(P.pharmacy.catalog) ? [{ id: 'drugs', label: t('catalogsPage.tabs.drugs'), content: <CatalogManager category="pharmacy" /> }] : []),
    ...(can(P.insurance.catalog) ? [{ id: 'services', label: t('catalogsPage.tabs.services'), content: api ? <ServicesCatalogTab /> : <LocalServicesCatalog /> }] : []),
    ...(can(P.laboratory.catalog) ? [{ id: 'exams', label: t('catalogsPage.tabs.exams'), content: api ? <LabCatalogTab /> : <CatalogManager category="laboratory" /> }] : []),
  ];
  return (
    <>
      <PageHeader title={t('catalogsPage.title')} description={t('catalogsPage.subtitle')} />
      <Tabs ariaLabel={t('catalogsPage.title')} tabs={tabs} />
    </>
  );
}
