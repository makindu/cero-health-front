import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/api/query-client';
import { usePreferences } from '@/core/preferences/preferences-store';
import { useMemo } from 'react';
import { referenceFromApi } from '../_shared/reference-data';
import { activityApi } from './activity-api';
import { closuresSource as closures, resultsSource as results } from './activity-source';
import { emptyCounts, movementReport, SERVICE_ORDER, type Granularity, type MovementReport } from './movement-rules';
import { movements } from './movement-service';

function useScoped(...key: string[]) {
  const { activeFacilityId } = usePreferences();
  return queryKeys.scoped(activeFacilityId, 'activity', ...key);
}

export const useMovementEvents = () => useQuery({ queryKey: useScoped('movements'), queryFn: () => movements.events(), staleTime: 5_000 });
export const useServiceResult = (from: string, to: string) => useQuery({ queryKey: useScoped('result', from, to), queryFn: () => results.report({ from, to }), enabled: from <= to, staleTime: 0 });
export const useClosures = () => useQuery({ queryKey: useScoped('closures'), queryFn: () => closures.list(), staleTime: 0 });
export const useClosurePreview = (month: string) => useQuery({ queryKey: useScoped('closure-preview', month), queryFn: () => closures.preview(month), staleTime: 0 });

const EMPTY: MovementReport = { rows: [], totals: emptyCounts(), byService: [] };

/** Mouvements d'une période : calculés par le serveur (API) ou à partir des événements locaux (démo hors ligne). */
export function useMovementReport(from: string, to: string, granularity: Granularity): { report: MovementReport; pending: boolean } {
  const api = referenceFromApi();
  const events = useQuery({ queryKey: useScoped('movements'), queryFn: () => movements.events(), enabled: !api, staleTime: 5_000 });
  const remote = useQuery({ queryKey: useScoped('movement-report', from, to, granularity), queryFn: () => activityApi.movements({ from, to, granularity }), enabled: api && from <= to, staleTime: 0 });
  const local = useMemo(() => movementReport(events.data ?? [], from, to, granularity, SERVICE_ORDER), [events.data, from, to, granularity]);
  return api ? { report: remote.data ?? EMPTY, pending: remote.isPending } : { report: local, pending: events.isPending };
}
