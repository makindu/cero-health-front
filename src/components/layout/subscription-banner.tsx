import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/core/auth/cero-id';
import { alertMessage, apiSubscription, canHide, type SubscriptionInfo } from '@/core/subscription/subscription-alert';
import { cn } from '@/utils/cn';

const STORAGE_KEY = 'cero-health.subscription-banner.hidden';
const today = (): string => new Date().toISOString().slice(0, 10);

function readHidden(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function writeHidden(value: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* stockage indisponible : le bandeau réapparaîtra, sans gravité */
  }
}

/**
 * Bandeau « votre abonnement se termine » : jaune quand la fin approche, rouge quand elle est imminente ou passée.
 * L'alerte vient de CERO CEPATEC ; elle concerne tous les utilisateurs de l'établissement, qui préviennent le propriétaire.
 */
export function SubscriptionBanner() {
  const { t, i18n } = useTranslation();
  const { activeFacility } = useAuth();
  const eid = activeFacility?.id != null ? String(activeFacility.id) : null;
  const [hidden, setHidden] = useState<Record<string, string>>(readHidden);

  const query = useQuery({
    queryKey: ['subscription-info', eid],
    enabled: eid !== null,
    queryFn: apiSubscription.info,
    select: (i: SubscriptionInfo) => i.alert,
    staleTime: 60_000,
    refetchInterval: 10 * 60_000,
  });

  const alert = query.data;
  if (!alert || eid === null) return null;
  if (canHide(alert) && hidden[eid] === today()) return null;

  const date = (iso: string | null): string =>
    iso ? new Date(iso).toLocaleDateString(i18n.language, { timeZone: 'Africa/Lubumbashi' }) : '';
  const message = alertMessage(alert, date);
  const danger = alert.level === 'danger';

  return (
    <div
      role={danger ? 'alert' : 'status'}
      className={cn(
        'no-print flex items-center gap-2 border-b px-4 py-1.5 text-xs font-medium',
        danger ? 'border-danger/50 bg-danger-soft text-danger-ink' : 'border-warning/40 bg-warning/15 text-foreground',
      )}
    >
      <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <strong>{t(message.key, message.values)}</strong> {t('subscription.owner')}
      </span>
      {canHide(alert) && (
        <button
          type="button"
          className="shrink-0 rounded p-0.5 hover:bg-foreground/10"
          aria-label={t('subscription.dismiss')}
          title={t('subscription.dismiss')}
          onClick={() => {
            const next = { ...hidden, [eid]: today() };
            setHidden(next);
            writeHidden(next);
          }}
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}
