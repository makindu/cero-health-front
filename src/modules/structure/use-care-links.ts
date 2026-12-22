import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { hospitalServiceService, type HospitalService } from '../administration/data';
import { careLinks } from './care-links-store';
import { STRUCTURE_AVAILABLE } from './use-structure';

/** Liens services de soins → unités de la structure. */
export function useCareLinks() {
  const { activeFacilityId } = usePreferences();
  return useQuery({ queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'care-links'), queryFn: () => careLinks.list(), enabled: STRUCTURE_AVAILABLE });
}

/** Tous les services de soins de l'établissement (liste complète, pour le rapprochement). */
export function useAllCareServices() {
  const { activeFacilityId } = usePreferences();
  return useQuery({
    queryKey: queryKeys.scoped(activeFacilityId, 'structure', 'care-services'),
    enabled: STRUCTURE_AVAILABLE,
    queryFn: async (): Promise<HospitalService[]> => (await hospitalServiceService.list({ page: 1, perPage: 500, search: '', filters: {}, sort: null })).rows,
  });
}
