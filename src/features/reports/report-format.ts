/** Pure helpers for road reports: which types show, how pins fade, how old a report is. */
import { ENABLED_REPORT_TYPES } from '@/config/app';
import { REPORT_SUBTYPES } from '@/services/rules/reports';
import type { HazardReport, ReportSubtype, ReportType } from '@/services/types';

/** Pins never fade below this, so an old report is still readable. */
export const MIN_REPORT_OPACITY = 0.55;

const toMs = (iso: string) => new Date(iso).getTime();

/** 1 when the report is new, falling linearly to 0.55 at expiry. */
export function reportOpacity(report: Pick<HazardReport, 'createdAt' | 'expiresAt'>, now: number | Date = Date.now()): number {
  const nowMs = typeof now === 'number' ? now : now.getTime();
  const start = toMs(report.createdAt);
  const end = toMs(report.expiresAt);
  if (!(end > start)) return MIN_REPORT_OPACITY;
  const t = Math.min(1, Math.max(0, (nowMs - start) / (end - start)));
  return 1 - t * (1 - MIN_REPORT_OPACITY);
}

/** Whether a type may be shown anywhere (sheet tiles, pins, alerts, prompts). One edit in config drops it. */
export function isReportTypeEnabled(type: ReportType): boolean {
  return ENABLED_REPORT_TYPES.includes(type);
}

/** Keeps only reports of enabled types. */
export function filterEnabledReports<T extends { type: ReportType }>(reports: readonly T[]): T[] {
  return reports.filter((r) => isReportTypeEnabled(r.type));
}

/** The types the report sheet offers, in the app's order. */
export function enabledReportTypes(): readonly ReportType[] {
  return ENABLED_REPORT_TYPES;
}

/** Subtypes the sheet shows as chips for a type. */
export function subtypesFor(type: ReportType): readonly ReportSubtype[] {
  return REPORT_SUBTYPES[type];
}

/** Speed (km/h) above which the sheet hides the note field: no typing while driving. */
export const NOTE_MAX_SPEED_KMH = 10;

export function isMoving(speedKmh: number | undefined): boolean {
  return (speedKmh ?? 0) > NOTE_MAX_SPEED_KMH;
}

/** How long the "Undo" toast stays after sending. */
export const UNDO_WINDOW_MS = 4000;
/** The still-there prompt closes itself after this long. */
export const STILL_THERE_AUTO_DISMISS_MS = 8000;
