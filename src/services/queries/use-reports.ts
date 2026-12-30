import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AREA_REFRESH_MS } from '@/config/app';
import { services } from '@/services';

import { applyVote } from '../rules/reports';
import type { HazardReport, ID, LatLng, NewReportInput, ReportVote } from '../types';
import {
  cancelRefetches,
  holdsReport,
  removeReport,
  restore,
  snapshot,
  updateReport,
  upsertReport,
  type Snapshot,
} from './cache';
import { cellCenter, qk } from './query-keys';

/**
 * Active road reports around `center` (null = disabled). Realtime-sync keeps the list current; with the live
 * backend, reports made by others nearby arrive by fetching the area again (AREA_REFRESH_MS).
 */
export function useReportsNear(center: LatLng | null, radiusM = 5000) {
  const at = center ? cellCenter(center) : null;
  return useQuery({
    queryKey: at ? qk.reportsNear(at, radiusM) : [...qk.reports(), 'near', 'off'],
    queryFn: () => services.reports.listNear(at as LatLng, radiusM),
    enabled: !!at,
    refetchInterval: AREA_REFRESH_MS.reports,
  });
}

/** Traffic segments around `center` (null = disabled). */
export function useTrafficNear(center: LatLng | null, radiusM = 5000) {
  const at = center ? cellCenter(center) : null;
  return useQuery({
    queryKey: at ? qk.trafficNear(at, radiusM) : [...qk.traffic(), 'near', 'off'],
    queryFn: () => services.reports.listTraffic(at as LatLng, radiusM),
    enabled: !!at,
    refetchInterval: AREA_REFRESH_MS.traffic,
  });
}

export function useCreateReport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: NewReportInput) => services.reports.create(input),
    onSuccess: (report) => {
      upsertReport(client, report);
      // Reporting earns reputation.
      void client.invalidateQueries({ queryKey: qk.me() });
    },
  });
}

interface ReportsContext {
  saved: Snapshot;
}

/**
 * "Still there" / "Not there". Optimistic: counts change at once and roll back if the server refuses.
 * Only the lists holding the report are touched.
 */
export function useVoteReport() {
  const client = useQueryClient();
  return useMutation<HazardReport, Error, { reportId: ID; vote: ReportVote }, ReportsContext>({
    mutationFn: ({ reportId, vote }) => services.reports.vote(reportId, vote),
    onMutate: async ({ reportId, vote }) => {
      const holds = holdsReport(reportId);
      await cancelRefetches(client, qk.reports(), holds);
      const saved = snapshot(client, qk.reports(), holds);
      updateReport(client, reportId, (r) => applyVote(r, vote));
      return { saved };
    },
    onError: (_error, _vars, context) => restore(client, context?.saved),
    onSuccess: (report) => upsertReport(client, report),
  });
}

/** Thanks the reporter. Optimistic like votes. */
export function useThankReport() {
  const client = useQueryClient();
  return useMutation<HazardReport, Error, ID, ReportsContext>({
    mutationFn: (reportId) => services.reports.thank(reportId),
    onMutate: async (reportId) => {
      const holds = holdsReport(reportId);
      await cancelRefetches(client, qk.reports(), holds);
      const saved = snapshot(client, qk.reports(), holds);
      updateReport(client, reportId, (r) => (r.iThanked ? r : { ...r, iThanked: true, thanksCount: r.thanksCount + 1 }));
      return { saved };
    },
    onError: (_error, _vars, context) => restore(client, context?.saved),
    onSuccess: (report) => upsertReport(client, report),
  });
}

/** Removes one of my own reports. */
export function useRemoveReport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (reportId: ID) => services.reports.remove(reportId),
    onSuccess: (_void, reportId) => removeReport(client, reportId),
  });
}
