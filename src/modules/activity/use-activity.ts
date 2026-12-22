import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { closures } from './closure-service';
import { movements } from './movement-service';
import { results } from './result-service';

function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'activity', ...key);
}

export const useMovementEvents = () => useQuery({ queryKey: useScoped('movements'), queryFn: () => movements.events(), staleTime: 5_000 });
export const useServiceResult = (from: string, to: string) => useQuery({ queryKey: useScoped('result', from, to), queryFn: () => results.report({ from, to }), enabled: from <= to, staleTime: 0 });
export const useClosures = () => useQuery({ queryKey: useScoped('closures'), queryFn: () => closures.list(), staleTime: 0 });
export const useClosurePreview = (month: string) => useQuery({ queryKey: useScoped('closure-preview', month), queryFn: () => closures.preview(month), staleTime: 0 });
