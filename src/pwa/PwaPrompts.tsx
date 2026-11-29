import { Download, RefreshCw, Share, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { applyUpdate, dismissInstall, installApp, isIos, isNativeShell, readDismissed, usePwa } from './pwa';

/**
 * Deux bandeaux discrets, en bas de l'écran : « Installer l'application » (PC, tablette, mobile) et « Nouvelle version disponible ».
 * Rien n'est imposé : l'installation et l'actualisation restent au choix de la personne (aucune saisie en cours n'est perdue).
 */
export function PwaPrompts() {
  const { t } = useTranslation();
  const pwa = usePwa();
  const [hidden, setHidden] = useState(readDismissed);
  if (isNativeShell()) return null;

  const ios = typeof navigator !== 'undefined' && isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  const showInstall = !pwa.installed && !hidden && (pwa.canInstall || ios);
  if (!pwa.updateReady && !showInstall) return null;

  const close = (): void => { dismissInstall(); setHidden(true); };

  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div role="status" className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg border border-border-strong bg-surface p-3 shadow-lg">
        {pwa.updateReady ? (
          <>
            <RefreshCw aria-hidden className="size-5 shrink-0 text-primary-ink" />
            <p className="flex-1 text-sm">{t('pwa.update', { defaultValue: 'Une nouvelle version est disponible.' })}</p>
            <Button size="sm" onClick={applyUpdate}>{t('pwa.refresh', { defaultValue: 'Actualiser' })}</Button>
          </>
        ) : pwa.canInstall ? (
          <>
            <Download aria-hidden className="size-5 shrink-0 text-primary-ink" />
            <p className="flex-1 text-sm">{t('pwa.install', { defaultValue: 'Installer CERO HEALTH sur cet appareil pour un accès rapide.' })}</p>
            <Button size="sm" onClick={() => void installApp().then((ok) => { if (!ok) close(); })}>{t('pwa.installAction', { defaultValue: 'Installer' })}</Button>
            <Button size="icon" variant="ghost" aria-label={t('pwa.later', { defaultValue: 'Plus tard' })} onClick={close}><X aria-hidden className="size-4" /></Button>
          </>
        ) : (
          <>
            <Share aria-hidden className="size-5 shrink-0 text-primary-ink" />
            <p className="flex-1 text-sm">{t('pwa.ios', { defaultValue: 'Pour installer : touchez Partager, puis « Sur l’écran d’accueil ».' })}</p>
            <Button size="icon" variant="ghost" aria-label={t('pwa.later', { defaultValue: 'Plus tard' })} onClick={close}><X aria-hidden className="size-4" /></Button>
          </>
        )}
      </div>
    </div>
  );
}
