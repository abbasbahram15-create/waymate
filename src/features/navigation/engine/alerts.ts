/** Road reports along the route and near the car. Task R renders them; this decides which ones count. */
import type { HazardReport, Route } from '@/services/types';
import type { Fix } from '@/stores/location-store';
import { distanceM } from '@/utils/geo';

import type { NavProgress } from './progress';
import { projectOnRoute } from './route-path';

export interface ReportAhead {
  report: HazardReport;
  distanceM: number;
}

/** Reports on the route (within `corridorM` of it), ahead of the car by at most `withinM`, nearest first. */
export function reportsAhead(
  route: Route,
  progress: Pick<NavProgress, 'alongM'>,
  reports: readonly HazardReport[],
  withinM = 1500,
  corridorM = 50,
): ReportAhead[] {
  const out: ReportAhead[] = [];
  for (const report of reports) {
    const hit = projectOnRoute(route, report.location);
    if (hit.offsetM > corridorM) continue;
    const ahead = hit.alongM - progress.alongM;
    if (ahead < 0 || ahead > withinM) continue;
    out.push({ report, distanceM: ahead });
  }
  return out.sort((a, b) => a.distanceM - b.distanceM);
}

/** Reports anywhere along a route (the preview's "N reports on this route"). */
export function reportsOnRoute(route: Route, reports: readonly HazardReport[], corridorM = 50): HazardReport[] {
  return reportsAhead(route, { alongM: 0 }, reports, Number.POSITIVE_INFINITY, corridorM).map((a) => a.report);
}

/** Reports within `radiusM` of the car that I have not voted on (and did not file myself): "Still there?". */
export function reportsToConfirm(fix: Pick<Fix, 'coords'>, reports: readonly HazardReport[], radiusM = 80): HazardReport[] {
  return reports.filter((r) => !r.myVote && !r.mine && distanceM(fix.coords, r.location) <= radiusM);
}
