import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { referenceFromApi } from '../_shared/reference-data';
import { templateApi } from './activity-api';
import { SECTION_IDS } from './closure-sections';
import { readClosureTemplate, resolveTemplate, type ClosureTemplate } from './closure-template';

export const useClosureTemplateKey = () => {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'activity', 'template');
};

/** Modèle de présentation de la clôture : celui de l'établissement (serveur) ou, en démo hors ligne, celui de l'appareil. En attendant le serveur : toutes les parties, dans l'ordre du produit. */
export function useClosureTemplate(): ClosureTemplate {
  const key = useClosureTemplateKey();
  const api = referenceFromApi();
  const q = useQuery({ queryKey: key, queryFn: () => templateApi.read(), enabled: api, staleTime: 30_000 });
  if (!api) return readClosureTemplate(SECTION_IDS);
  return q.data ?? resolveTemplate(null, SECTION_IDS);
}
