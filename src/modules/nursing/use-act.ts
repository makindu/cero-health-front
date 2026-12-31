import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { describeBusinessError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { FINANCE_AVAILABLE } from '../finance/use-finance';
import { act } from './act';

/** Actes prescrits : sur l'API réelle (facture créée par le serveur) ou en mode local. */
export const ACT_AVAILABLE = referenceFromApi() || FINANCE_AVAILABLE;
/** Prescription d'actes depuis une visite d'hospitalisation : mode local seulement (le serveur les rattache à une consultation). */
export const ACT_VISITS_AVAILABLE = ACT_AVAILABLE && !referenceFromApi();

/** Sur l'API réelle, les actes sont demandés pour UN patient ; en local, tous. */
export function useActOrders(patientId?: string) {
  const { activeFacilityId } = usePreferences();
  return useQuery({
    queryKey: queryKeys.scoped(activeFacilityId, 'acts', 'orders', patientId ?? 'all'),
    queryFn: () => act.list(patientId),
    enabled: ACT_AVAILABLE && (!referenceFromApi() || Boolean(patientId)),
  });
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
