import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import type { DashboardWidget } from './widgets';

/** Choix personnel des modules affichés : décocher un module le retire du tableau de bord (et de ses chargements). */
export function CustomizeDialog({ widgets, hidden, onToggle, onReset, onClose }: { widgets: readonly DashboardWidget[]; hidden: ReadonlySet<string>; onToggle: (id: string) => void; onReset: () => void; onClose: () => void }) {
  const { t } = useTranslation('dashboard');
  return (
    <Dialog open onClose={onClose} title={t('customize.title')} description={t('customize.body')}
      footer={<><Button variant="outline" onClick={onReset} disabled={hidden.size === 0}>{t('customize.reset')}</Button><Button onClick={onClose}>{t('customize.done')}</Button></>}>
      <ul className="space-y-2 text-sm">
        {widgets.map((w) => (
          <li key={w.id}>
            <label className="flex items-center gap-2"><input type="checkbox" checked={!hidden.has(w.id)} onChange={() => onToggle(w.id)} />{t(`widgets.${w.id}`)}</label>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
