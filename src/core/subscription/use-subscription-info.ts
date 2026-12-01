import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/core/auth/cero-id';
import { apiSubscription, type SubscriptionInfo } from './subscription-alert';

/** Forfait et alerte de l'etablissement actif. Meme cle que la banniere : un seul appel pour les deux. */
export function useSubscriptionInfo() {
  const { activeFacility } = useAuth();
  const eid = activeFacility?.id != null ? String(activeFacility.id) : null;

  return useQuery<SubscriptionInfo>({
    queryKey: ['subscription-info', eid],
    enabled: eid !== null,
    queryFn: apiSubscription.info,
    staleTime: 60_000,
    refetchInterval: 10 * 60_000,
  });
}