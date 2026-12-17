import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { describeBusinessError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { FINANCE_AVAILABLE } from '../finance/use-finance';
import { act } from './act';

/** Les actes prescrits n'existent qu'en mode local pour l'instant (le serveur réel n'a pas encore ce circuit). */
export const ACT_AVAILABLE = FINANCE_AVAILABLE && !referenceFromApi();

export function useActOrders() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'acts', 'orders'), queryFn: () => act.list(), enabled: ACT_AVAILABLE });
}

export function useActCatalog() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'acts', 'catalog'), queryFn: () => act.catalog(), enabled: ACT_AVAILABLE });
}

/** Mutation : invalide aussi la facturation et les soins à donner (la prescription crée ou annule une facture). */
export function useActMutation<I, R>(run: (input: I) => Promise<R>, options: { successTitle: string; onDone?: (result: R) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      for (const key of ['acts', 'finance', 'care']) void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, key) });
      toast({ tone: 'success', title: options.successTitle });
      options.onDone?.(result);
    },
    onError: (error) => {
      const business = describeBusinessError(t, error);
      toast({ tone: 'danger', title: business ?? t('module.saveFailed'), description: business ? undefined : t('module.saveFailedHint') });
    },
  });
}
