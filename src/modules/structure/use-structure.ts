import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { describeBusinessError } from '../_shared/business-error';
import { referenceFromApi } from '../_shared/reference-data';
import { FINANCE_AVAILABLE } from '../finance/use-finance';
import { orgSource } from './org-service';
import { orgLinks } from './org-links-store';
import { revenueService } from './org-revenue-service';

/** La structure n'existe qu'en mode local pour l'instant : elle viendra de CERO ID CORE quand l'API sera branchée. */
export const STRUCTURE_AVAILABLE = FINANCE_AVAILABLE && !referenceFromApi();

export function useOrgSnapshot() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure'), queryFn: () => orgSource.snapshot(), enabled: STRUCTURE_AVAILABLE });
}

/** Rattachements de HEALTH aux unités (propres à cette application). */
export function useOrgLinks() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'links'), queryFn: () => orgLinks.list(), enabled: STRUCTURE_AVAILABLE });
}

export function useOrgGroups() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'groups'), queryFn: () => orgLinks.groups(), enabled: STRUCTURE_AVAILABLE });
}

export function useCatalogEntries(enabled: boolean) {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'catalog'), queryFn: () => revenueService.catalog(), enabled: STRUCTURE_AVAILABLE && enabled });
}

/** Recettes par unité sur une période (rechargées à chaque affichage : les factures évoluent en dehors de cet écran). */
export function useRevenue(range: { from: string; to: string }, enabled: boolean) {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'revenue', range.from, range.to), queryFn: () => revenueService.byUnit(range), enabled: STRUCTURE_AVAILABLE && enabled, staleTime: 0 });
}

/** Personnel actif pouvant être responsable d'une unité (liste fermée, chargée une fois). */
export function useHeadCandidates() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'head-candidates'), queryFn: () => orgSource.headCandidates(), enabled: STRUCTURE_AVAILABLE });
}

export function useOrgMutation<I, R>(run: (input: I) => Promise<R>, options: { successTitle: string; onDone?: (result: R) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'structure') });
      toast({ tone: 'success', title: options.successTitle });
      options.onDone?.(result);
    },
    onError: (error) => {
      const business = describeBusinessError(t, error);
      toast({ tone: 'danger', title: business ?? t('module.saveFailed'), description: business ? undefined : t('module.saveFailedHint') });
    },
  });
}
