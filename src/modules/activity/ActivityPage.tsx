import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/page-header';
import { Tabs } from '@/components/ui/tabs';
import { referenceFromApi } from '../_shared/reference-data';
import { ClosuresPanel } from './ClosuresPanel';
import { MovementsPanel } from './MovementsPanel';
import { ResultPanel } from './ResultPanel';

/** Activité des services : mouvements des malades, résultat par service et clôture mensuelle figée. */
export default function ActivityPage() {
  const { t } = useTranslation('activity');
  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')} />
      {referenceFromApi() ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('apiSoon')}</p> : (
        <Tabs ariaLabel={t('title')} tabs={[
          { id: 'movements', label: t('tabs.movements'), content: <MovementsPanel /> },
          { id: 'result', label: t('tabs.result'), content: <ResultPanel /> },
          { id: 'closures', label: t('tabs.closures'), content: <ClosuresPanel /> },
        ]} />
      )}
    </>
  );
}
