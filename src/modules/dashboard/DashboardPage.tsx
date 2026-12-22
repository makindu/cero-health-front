import { SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { serverFeatures } from '../_shared/reference-data';
import { CustomizeDialog } from './CustomizeDialog';
import { useHiddenWidgets } from './use-dashboard-layout';
import { WidgetHost } from './WidgetHost';
import { isWardDesk } from './desks';
import { DASHBOARD_WIDGETS, type WidgetContext } from './widgets';

/**
 * Tableau de bord par modules : le registre (widgets.tsx) dit ce que chaque module exige ; la page n'affiche que ceux
 * auxquels l'utilisateur a droit et qu'il n'a pas masqués, et chacun se charge seul, quand il approche de l'écran.
 */
export default function DashboardPage() {
  const { t } = useTranslation('dashboard');
  const { can } = usePermissions();
  const { hidden, toggle, reset } = useHiddenWidgets();
  const [customizing, setCustomizing] = useState(false);
  const doctorDesk = serverFeatures() && can(PERMISSIONS.consultations.create);
  const nurseDesk = serverFeatures() && !doctorDesk && can(PERMISSIONS.nursing.record);
  const wardDesk = isWardDesk(can);
  const allowed = useMemo(() => {
    const context: WidgetContext = { can, doctorDesk, nurseDesk, wardDesk };
    return DASHBOARD_WIDGETS.filter((w) => w.available(context));
  }, [can, doctorDesk, nurseDesk, wardDesk]);
  const shown = allowed.filter((w) => !hidden.has(w.id));
  const full = shown.filter((w) => w.span === 'full');
  const columns = shown.filter((w) => w.span === 'column');

  return (
    <>
      <PageHeader title={t('title')} description={t('subtitle')}
        actions={<Button variant="outline" size="sm" leftIcon={<SlidersHorizontal className="size-4" />} onClick={() => setCustomizing(true)}>{t('customize.open')}</Button>} />
      <div className="space-y-4">
        {full.map((w) => <WidgetHost key={w.id} Widget={w.Component} minHeight={w.minHeight} />)}
        {columns.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-3">
            {columns.map((w) => <WidgetHost key={w.id} Widget={w.Component} minHeight={w.minHeight} />)}
          </div>
        )}
        {shown.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{allowed.length === 0 ? t('empty.noAccess') : t('empty.allHidden')}</p>}
      </div>
      {customizing && <CustomizeDialog widgets={allowed} hidden={hidden} onToggle={toggle} onReset={reset} onClose={() => setCustomizing(false)} />}
    </>
  );
}
