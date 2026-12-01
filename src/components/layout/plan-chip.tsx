import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSubscriptionInfo } from '@/core/subscription/use-subscription-info';
import { cn } from '@/utils/cn';

/** Forfait de l'etablissement, en bas du menu. Le proprietaire a en plus un lien vers CERO ID (si l'adresse est configuree). */
export function PlanChip() {
  const { t } = useTranslation();
  const { data } = useSubscriptionInfo();
  if (!data?.planName) return null;

  const portal = String(import.meta.env.VITE_PORTAL_URL ?? '').trim();
  const level = data.alert?.level;

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-full', level === 'danger' ? 'bg-red-500' : level === 'warning' ? 'bg-amber-400' : 'bg-emerald-500')}
      />
      <span className="min-w-0 truncate">
        <span className="text-nav-muted">{t('subscription.plan')} </span>
        <span className="font-medium text-nav-foreground">{data.planName}</span>
      </span>
      {data.isOwner && portal !== '' ? (
        <a
          href={portal}
          target="_blank"
          rel="noopener noreferrer"
          title={t('subscription.manage')}
          aria-label={t('subscription.manage')}
          className="ms-auto shrink-0 text-nav-muted hover:text-nav-foreground"
        >
          <ExternalLink aria-hidden className="size-4" />
        </a>
      ) : null}
    </div>
  );
}