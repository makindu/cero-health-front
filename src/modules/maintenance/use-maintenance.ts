import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { serverFeatures } from '../_shared/reference-data';
import { maintenanceSource as maintenance } from './maintenance-source';

/** Disponible en démo locale et sur l'API réelle (lot D). */
export const MAINTENANCE_AVAILABLE = serverFeatures();

/** Même portée « stores » que le stock : `useStoreMutation` rafraîchit la liste après chaque action. */
function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'stores', 'maintenance', ...key);
}
export const useMaintenanceList = () => useQuery({ queryKey: useScoped('list'), queryFn: () => maintenance.list(), enabled: MAINTENANCE_AVAILABLE, staleTime: 0 });
export const useMaintenanceUnits = () => useQuery({ queryKey: useScoped('units'), queryFn: () => maintenance.units(), enabled: MAINTENANCE_AVAILABLE, staleTime: 0 });
export const useMaintenanceTypes = () => useQuery({ queryKey: useScoped('types'), queryFn: () => maintenance.types(), enabled: MAINTENANCE_AVAILABLE, staleTime: 0 });
