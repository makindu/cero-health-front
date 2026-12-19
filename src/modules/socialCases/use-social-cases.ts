import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { describeBusinessError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { FINANCE_AVAILABLE } from '../finance/use-finance';
import { socialCases } from './case-service';

/** Les cas sociaux n'existent qu'en mode local pour l'instant (ils s'appuient sur les catégories, les couvertures et la facturation locales). */
export const SOCIAL_CASES_AVAILABLE = FINANCE_AVAILABLE && !referenceFromApi();

function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'social-cases', ...key);
}

export function useCases() {
  return useQuery({ queryKey: useScoped('list'), queryFn: () => socialCases.list(), enabled: SOCIAL_CASES_AVAILABLE });
}
export function useReport(range: { from: string; to: string } | null) {
  return useQuery({ queryKey: useScoped('report', range?.from ?? 'all', range?.to ?? 'all'), queryFn: () => socialCases.report(range), enabled: SOCIAL_CASES_AVAILABLE, staleTime: 0 });
}
export function usePatientChoices(enabled: boolean) {
  return useQuery({ queryKey: useScoped('patients'), queryFn: () => socialCases.patients(), enabled: SOCIAL_CASES_AVAILABLE && enabled });
}
export function useDecisionOptions(enabled: boolean) {
  return useQuery({ queryKey: useScoped('options'), queryFn: () => socialCases.decisionOptions(), enabled: SOCIAL_CASES_AVAILABLE && enabled, staleTime: 0 });
}

export function useCaseMutation<I, R>(run: (input: I) => Promise<R>, options: { successTitle: string; onDone?: (result: R) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      // Un accord ou une clôture change aussi la catégorie du patient et ses couvertures : on rafraîchit ces listes.
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'social-cases') });
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'finance') });
      toast({ tone: 'success', title: options.successTitle });
      options.onDone?.(result);
    },
    onError: (error) => {
      const business = describeBusinessError(t, error);
      toast({ tone: 'danger', title: business ?? t('module.saveFailed'), description: business ? undefined : t('module.saveFailedHint') });
    },
  });
}
