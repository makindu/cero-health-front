import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { ActionFormDialog } from '../_shared/action-form-dialog';
import { useInvalidateSetting, useSetting, writeSetting } from '../settings/app-settings';
import { CARE_EXCEED_KEY } from './care-rules';

/**
 * Réglage Administration : l'infirmier peut-il donner plus que la quantité prescrite ?
 * Par défaut NON (refus strict). Si l'établissement l'autorise, le dépassement demande une confirmation et reste tracé.
 */
export function CareSettings() {
  const { t } = useTranslation('nursing');
  const [open, setOpen] = useState(false);
  const setting = useSetting(CARE_EXCEED_KEY, 'false');
  const refresh = useInvalidateSetting(CARE_EXCEED_KEY);
  const allowed = setting.data === 'true';
  return (
    <Can permission={PERMISSIONS.administration.manageSettings}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="max-w-2xl">
            <h2 className="text-sm font-semibold">{t('care.settings.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('care.settings.hint')}</p>
            <p className="mt-2 text-sm font-medium">{allowed ? t('care.settings.stateAllowed') : t('care.settings.stateStrict')}</p>
          </div>
          <Button variant="outline" leftIcon={<ShieldAlert className="size-4" />} onClick={() => setOpen(true)}>{t('care.settings.change')}</Button>
        </div>
      </Card>
      {open && (
        <ActionFormDialog
          open
          onClose={() => setOpen(false)}
          invalidate={['app-settings']}
          title={t('care.settings.title')}
          description={t('care.settings.hint')}
          submitLabel={t('care.settings.save')}
          fields={[{
            name: 'mode', label: t('care.settings.field'), type: 'select', required: true,
            options: [{ value: 'strict', label: t('care.settings.optStrict') }, { value: 'allowed', label: t('care.settings.optAllowed') }],
          }]}
          defaultValues={{ mode: allowed ? 'allowed' : 'strict' }}
          execute={async (v) => {
            await writeSetting(CARE_EXCEED_KEY, v.mode === 'allowed' ? 'true' : 'false');
            await refresh();
            return { isDemo: false };
          }}
        />
      )}
    </Can>
  );
}
