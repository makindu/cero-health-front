import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { showDialogError } from '../finance/dialog-error';
import { useToast } from '@/components/feedback/toast';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { describeBusinessError } from '../_shared/business-error';
import { env } from '@/core/config/env';
import { referenceFromApi } from '../_shared/reference-data';
import { stores } from './store-service';

/** Les magasins n'existent qu'en mode local pour l'instant (le stock de production reste géré dans UZISHA et la pharmacie). */
export const STORES_AVAILABLE = env.localMode && !referenceFromApi();

function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'stores', ...key);
}

export const useStoreList = () => useQuery({ queryKey: useScoped('list'), queryFn: () => stores.list(), enabled: STORES_AVAILABLE });
export const useStaff = () => useQuery({ queryKey: useScoped('staff'), queryFn: () => stores.staff(), enabled: STORES_AVAILABLE });
export const useStoreMembers = () => useQuery({ queryKey: useScoped('members'), queryFn: () => stores.members(), enabled: STORES_AVAILABLE, staleTime: 0 });
export const useStoresWatch = () => useQuery({ queryKey: useScoped('watch'), queryFn: () => stores.watch(), enabled: STORES_AVAILABLE, staleTime: 60_000 });
export const useSuppliers = () => useQuery({ queryKey: useScoped('suppliers'), queryFn: () => stores.suppliers(), enabled: STORES_AVAILABLE });
export const useMotifs = () => useQuery({ queryKey: useScoped('motifs'), queryFn: () => stores.motifs(), enabled: STORES_AVAILABLE, staleTime: 0 });
export const useConsumptions = (from: string, to: string) => useQuery({ queryKey: useScoped('consumptions', from, to), queryFn: () => stores.consumptions({ from, to }), enabled: STORES_AVAILABLE, staleTime: 0 });
export const useItemChoices = () => useQuery({ queryKey: useScoped('items'), queryFn: () => stores.items(), enabled: STORES_AVAILABLE });
export const useStock = (storeId: string) => useQuery({ queryKey: useScoped('stock', storeId), queryFn: () => stores.stock(storeId), enabled: STORES_AVAILABLE && storeId !== '', staleTime: 0 });
export const useCard = (storeId: string, itemId: string) => useQuery({ queryKey: useScoped('card', storeId, itemId), queryFn: () => stores.card(storeId, itemId), enabled: STORES_AVAILABLE && storeId !== '' && itemId !== '', staleTime: 0 });
export const useMovements = (storeId: string) => useQuery({ queryKey: useScoped('movements', storeId), queryFn: () => stores.movements(storeId), enabled: STORES_AVAILABLE && storeId !== '', staleTime: 0 });
export const useTransfers = () => useQuery({ queryKey: useScoped('transfers'), queryFn: () => stores.transfers(), enabled: STORES_AVAILABLE, staleTime: 0 });
export const useInventories = () => useQuery({ queryKey: useScoped('inventories'), queryFn: () => stores.inventories(), enabled: STORES_AVAILABLE, staleTime: 0 });

export function useStoreMutation<I, R>(run: (input: I) => Promise<R>, options: { successTitle: string; onDone?: (result: R) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeFacilityId } = usePreferences();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'stores') });
      // Le stock de la pharmacie est partagé : on rafraîchit aussi ses écrans.
      void queryClient.invalidateQueries({ queryKey: queryKeys.scoped(activeFacilityId, 'pharmacy') });
      toast({ tone: 'success', title: options.successTitle });
      options.onDone?.(result);
    },
    onError: (error) => {
      const business = describeBusinessError(t, error);
      if (business && showDialogError(business)) return;
      toast({ tone: 'danger', title: business ?? t('module.saveFailed'), description: business ? undefined : t('module.saveFailedHint') });
    },
  });
}
