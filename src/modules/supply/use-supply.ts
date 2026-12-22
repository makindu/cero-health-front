import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { STORES_AVAILABLE } from '../stores/use-stores';
import { supply } from './supply-service';

/** Même portée « stores » que les magasins : chaque action sur le stock ou sur une demande rafraîchit les deux. */
function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'stores', 'supply', ...key);
}
export const useSupplyList = () => useQuery({ queryKey: useScoped('list'), queryFn: () => supply.list(), enabled: STORES_AVAILABLE, staleTime: 0 });
export const useSupplySetup = () => useQuery({ queryKey: useScoped('setup'), queryFn: () => supply.setup(), enabled: STORES_AVAILABLE, staleTime: 0 });
