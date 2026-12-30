/**
 * Road report rules (SPEC §5.4, ARCHITECTURE §10.3), shared by the backend and the UI
 * (the UI applies votes optimistically with the same function the server uses).
 */
import type { HazardReport, ReportSubtype, ReportType, ReportVote } from '../types';

export const REPORT_TYPES: readonly ReportType[] = ['traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure'];

/** Minutes a report stays on the map without confirmations. */
export const REPORT_LIFETIME_MIN: Record<ReportType, number> = {
  traffic: 30,
  police: 60,
  accident: 120,
  hazard: 240,
  checkpoint: 120,
  closure: 1440,
};

/** Subtypes per type, in the order the report sheet shows them. */
export const REPORT_SUBTYPES: Record<ReportType, ReportSubtype[]> = {
  traffic: ['traffic_moderate', 'traffic_heavy', 'traffic_standstill'],
  police: ['police_visible', 'police_hidden'],
  accident: ['accident_minor', 'accident_major'],
  hazard: [
    'hazard_object',
    'hazard_pothole',
    'hazard_stopped_vehicle',
    'hazard_flood',
    'hazard_dust',
    'hazard_fog',
    'hazard_construction',
  ],
  checkpoint: ['checkpoint_normal', 'checkpoint_slow', 'checkpoint_closed'],
  closure: ['closure_full', 'closure_lane'],
};

/** "Not there" votes needed above "still there" votes to remove a report early. */
export const REMOVE_MARGIN = 3;

export function reportTypeOfSubtype(subtype: ReportSubtype): ReportType {
  const type = REPORT_TYPES.find((t) => REPORT_SUBTYPES[t].includes(subtype));
  if (!type) throw new RangeError(`Unknown report subtype: ${subtype}`);
  return type;
}

export function isSubtypeOf(type: ReportType, subtype: ReportSubtype): boolean {
  return REPORT_SUBTYPES[type].includes(subtype);
}

export function reportLifetimeMs(type: ReportType): number {
  return REPORT_LIFETIME_MIN[type] * 60_000;
}

const toMs = (now: Date | number) => (typeof now === 'number' ? now : now.getTime());

export interface VoteOptions {
  /**
   * Whether a "still there" extends the report (default true). The server extends it only the first
   * time a person confirms it: changing one's vote back and forth must not keep a report alive.
   */
  extend?: boolean;
}

/**
 * Applies one user's vote. `previous` is that user's earlier vote (defaults to `report.myVote`, the
 * viewer's own vote, which is what the UI has); changing a vote moves it, repeating it does nothing.
 * A "still there" extends expiry by half the lifetime, capped at now + lifetime, and marks the report
 * confirmed now (unless `extend` is false).
 */
export function applyVote(
  report: HazardReport,
  vote: ReportVote,
  now: Date | number = Date.now(),
  previous: ReportVote | undefined = report.myVote,
  { extend = true }: VoteOptions = {},
): HazardReport {
  if (previous === vote) return { ...report, myVote: vote };
  const nowMs = toMs(now);
  let stillThereCount = report.stillThereCount;
  let notThereCount = report.notThereCount;
  if (previous === 'still_there') stillThereCount = Math.max(0, stillThereCount - 1);
  if (previous === 'not_there') notThereCount = Math.max(0, notThereCount - 1);
  const next: HazardReport = { ...report, myVote: vote };
  if (vote === 'still_there') {
    stillThereCount += 1;
  } else {
    notThereCount += 1;
  }
  if (vote === 'still_there' && extend) {
    const lifetime = reportLifetimeMs(report.type);
    const extended = Math.min(Date.parse(report.expiresAt) + lifetime / 2, nowMs + lifetime);
    next.expiresAt = new Date(Math.max(extended, Date.parse(report.expiresAt))).toISOString();
    next.lastConfirmedAt = new Date(nowMs).toISOString();
  }
  next.stillThereCount = stillThereCount;
  next.notThereCount = notThereCount;
  return next;
}

/** True when enough people said the report is gone. */
export function shouldRemove(report: Pick<HazardReport, 'stillThereCount' | 'notThereCount'>): boolean {
  return report.notThereCount >= report.stillThereCount + REMOVE_MARGIN;
}

export function isReportActive(report: Pick<HazardReport, 'expiresAt'>, now: Date | number = Date.now()): boolean {
  return Date.parse(report.expiresAt) > toMs(now);
}

/** 1 when just created (or confirmed) … 0 at expiry; pins fade with it. */
export function reportFreshness(
  report: Pick<HazardReport, 'createdAt' | 'expiresAt' | 'lastConfirmedAt'>,
  now: Date | number = Date.now(),
): number {
  const start = Date.parse(report.lastConfirmedAt ?? report.createdAt);
  const end = Date.parse(report.expiresAt);
  if (!(end > start)) return 0;
  return Math.max(0, Math.min(1, (end - toMs(now)) / (end - start)));
}
