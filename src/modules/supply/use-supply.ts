import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { usePreferences } from '@/core/preferences/preferences-store';
import { referenceFromApi, serverFeatures } from '../_shared/reference-data';
import { supplyApi } from './supply-api';
import { supplySource as supply } from './supply-source';

/** Démo locale et API réelle (lot A). */
export const SUPPLY_AVAILABLE = serverFeatures();

/** Même portée « stores » que les magasins : chaque action sur le stock ou sur une demande rafraîchit les deux. */
function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'stores', 'supply', ...key);
}
export const useSupplyList = () => useQuery({ queryKey: useScoped('list'), queryFn: () => supply.list(), enabled: SUPPLY_AVAILABLE, staleTime: 0 });
/** Sans le droit « demander pour tous », le service demandeur est choisi parmi SES unités (CORE : structure/my-units). */
export function useSupplySetup() {
  const { can } = usePermissions();
  const requestAll = can(PERMISSIONS.supply.requestAll);
  // Les listes de la demande (articles, magasins, services) ne servent qu'à CRÉER une demande : un valideur, un comptable ou un logisticien n'en a pas besoin et n'a pas à posséder ces droits.
  const canRequest = can(PERMISSIONS.supply.request) || requestAll;
  const key = useScoped('setup', requestAll ? 'all' : 'own');
  return useQuery({ queryKey: key, queryFn: () => supply.setup({ requestAll }), enabled: SUPPLY_AVAILABLE && canRequest, staleTime: 0 });
}
/** Connecté seulement : réglage « validation du service exigée ». */
export const useSupplySettings = () => useQuery({ queryKey: useScoped('settings'), queryFn: () => supplyApi.settings(), enabled: SUPPLY_AVAILABLE && referenceFromApi(), staleTime: 0 });
