/**
 * Road reports and traffic for the demo backend. Rules (lifetimes, votes, removal, reputation) come
 * from `src/services/rules`, the same code the UI uses for optimistic updates.
 */
import { ENABLED_REPORT_TYPES } from '@/config/app';
import { distanceM } from '@/utils/geo';
import { newId } from '@/utils/id';
import { parseInput, schemas } from '@/utils/validation';

import { type ReportsService, ServiceError } from '../contracts';
import { REPUTATION_POINTS } from '../rules/reputation';
import { applyVote, isReportActive, reportLifetimeMs, shouldRemove } from '../rules/reports';
import type { ID, LatLng, ReportVote } from '../types';
import type { MockContext } from './context';
import type { ReportRecord } from './db';
import { addReputation } from './ops';
import { roadNameAt } from './places';
import { reportView, trafficView } from './views';

/** A just-created report can be undone (SPEC: 4 s) without spending the rate limit. */
const UNDO_WINDOW_MS = 30_000;

export function isVisibleReport(ctx: MockContext, r: ReportRecord, viewerId: ID | null): boolean {
  if (!ENABLED_REPORT_TYPES.includes(r.type) || !isReportActive(r, ctx.now())) return false;
  const viewer = ctx.user(viewerId);
  return !viewer || !viewer.blocked.includes(r.reporterId);
}

/** Tells this device about a new or changed report, unless its user may not see it (e.g. blocked reporter). */
function emitReport(ctx: MockContext, r: ReportRecord): void {
  if (isVisibleReport(ctx, r, ctx.userId)) ctx.emit({ type: 'report.upserted', report: reportView(ctx, r, ctx.userId) });
}

/**
 * Records one person's vote (the `vote` call and simulated people): counts, expiry, the reporter's
 * reputation. Repeating a vote changes nothing; changing it moves it. A "still there" extends the
 * report only the first time that person confirms it, and the reporter's point for it goes when the
 * vote changes, so flipping a vote neither keeps a report alive nor earns points. A report voted away
 * is deleted.
 */
export function recordVote(ctx: MockContext, r: ReportRecord, voterId: ID, vote: ReportVote): void {
  const previous = r.votes[voterId];
  if (previous === vote) return;
  const confirmedBy = r.confirmedBy ?? [];
  const extend = vote === 'still_there' && !confirmedBy.includes(voterId);
  const next = applyVote(reportView(ctx, r, voterId), vote, ctx.now(), previous, { extend });
  r.stillThereCount = next.stillThereCount;
  r.notThereCount = next.notThereCount;
  r.expiresAt = next.expiresAt;
  if (next.lastConfirmedAt) r.lastConfirmedAt = next.lastConfirmedAt;
  r.votes[voterId] = vote;
  if (extend) r.confirmedBy = [...confirmedBy, voterId];
  ctx.persist();
  if (previous === 'still_there') addReputation(ctx, r.reporterId, -REPUTATION_POINTS.stillThere);
  if (vote === 'still_there') addReputation(ctx, r.reporterId, REPUTATION_POINTS.stillThere);
  if (shouldRemove(r)) {
    delete ctx.db.reports[r.id];
    ctx.emit({ type: 'report.removed', reportId: r.id });
  } else {
    emitReport(ctx, r);
  }
}

/** Deletes expired reports and tells listeners. */
export function sweepExpiredReports(ctx: MockContext): void {
  for (const r of Object.values(ctx.db.reports)) {
    if (!isReportActive(r, ctx.now())) {
      delete ctx.db.reports[r.id];
      ctx.emit({ type: 'report.removed', reportId: r.id });
      ctx.persist();
    }
  }
}

/** Stores a new report (used by `create` and by the simulation). */
export function insertReport(
  ctx: MockContext,
  input: Pick<ReportRecord, 'type' | 'subtype' | 'location' | 'heading' | 'note' | 'reporterId'> &
    Partial<Pick<ReportRecord, 'createdAt' | 'stillThereCount' | 'notThereCount' | 'thanksCount' | 'roadName'>>,
): ReportRecord {
  const createdAt = input.createdAt ?? ctx.nowIso();
  const record: ReportRecord = {
    id: newId('rep'),
    type: input.type,
    subtype: input.subtype,
    location: { latitude: input.location.latitude, longitude: input.location.longitude },
    heading: input.heading,
    roadName: input.roadName ?? roadNameAt(ctx, input.location),
    note: input.note,
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + reportLifetimeMs(input.type)).toISOString(),
    reporterId: input.reporterId,
    stillThereCount: input.stillThereCount ?? 0,
    notThereCount: input.notThereCount ?? 0,
    thanksCount: input.thanksCount ?? 0,
    votes: {},
    thankedBy: [],
  };
  ctx.db.reports[record.id] = record;
  ctx.persist();
  emitReport(ctx, record);
  return record;
}

/** A report the user can see (active, enabled type, reporter not blocked): others are "gone". */
function visibleReport(ctx: MockContext, reportId: unknown, viewerId: ID): ReportRecord {
  const id = parseInput(schemas.id, reportId);
  const r = ctx.db.reports[id];
  if (!r || !isVisibleReport(ctx, r, viewerId)) throw new ServiceError('not_found', 'Report is gone');
  return r;
}

function area(center: unknown, radiusM: unknown): { center: LatLng; radiusM: number } {
  return { center: parseInput(schemas.latLng, center), radiusM: parseInput(schemas.radiusM, radiusM) };
}

export function createReportsService(ctx: MockContext): ReportsService {
  return {
    listNear: (center, radiusM) =>
      ctx.call('reports.listNear', () => {
        const q = area(center, radiusM);
        return Object.values(ctx.db.reports)
          .filter((r) => isVisibleReport(ctx, r, ctx.userId))
          .map((r) => ({ r, d: distanceM(q.center, r.location) }))
          .filter(({ d }) => d <= q.radiusM)
          .sort((a, b) => a.d - b.d)
          .map(({ r }) => reportView(ctx, r, ctx.userId));
      }),

    listTraffic: (center, radiusM) =>
      ctx.call('reports.listTraffic', () => {
        const q = area(center, radiusM);
        return Object.values(ctx.db.traffic)
          .filter((t) => t.geometry.some((p) => distanceM(q.center, p) <= q.radiusM))
          .map(trafficView);
      }),

    create: (input) =>
      ctx.call('reports.create', () => {
        const user = ctx.requireUser();
        const data = parseInput(schemas.newReport, input);
        if (!ENABLED_REPORT_TYPES.includes(data.type)) {
          throw new ServiceError('invalid_input', 'Report type is not available', { details: { field: 'type' } });
        }
        const limit = ctx.limits.reports.hit(user.id, ctx.now());
        if (!limit.ok) throw new ServiceError('rate_limited', 'Too many reports', { retryAfterS: limit.retryAfterS });
        const record = insertReport(ctx, { ...data, reporterId: user.id });
        addReputation(ctx, user.id, REPUTATION_POINTS.report);
        ctx.touchContent();
        return reportView(ctx, record, user.id);
      }),

    vote: (reportId, vote) =>
      ctx.call('reports.vote', () => {
        const user = ctx.requireUser();
        const r = visibleReport(ctx, reportId, user.id);
        const v = parseInput(schemas.reportVote, vote);
        if (r.reporterId === user.id) throw new ServiceError('forbidden', 'You cannot vote on your own report');
        if (r.votes[user.id] === v) return reportView(ctx, r, user.id);
        recordVote(ctx, r, user.id, v);
        ctx.touchContent();
        // Also for a report this vote removed: the caller gets its final counts.
        return reportView(ctx, r, user.id);
      }),

    thank: (reportId) =>
      ctx.call('reports.thank', () => {
        const user = ctx.requireUser();
        const r = visibleReport(ctx, reportId, user.id);
        if (r.reporterId === user.id) throw new ServiceError('forbidden', 'You cannot thank yourself');
        if (!r.thankedBy.includes(user.id)) {
          r.thankedBy.push(user.id);
          r.thanksCount += 1;
          addReputation(ctx, r.reporterId, REPUTATION_POINTS.thanks);
          ctx.touchContent();
          emitReport(ctx, r);
        }
        return reportView(ctx, r, user.id);
      }),

    remove: (reportId) =>
      ctx.call('reports.remove', () => {
        const user = ctx.requireUser();
        const id = parseInput(schemas.id, reportId);
        const r = ctx.db.reports[id];
        if (!r) throw new ServiceError('not_found', 'Report is gone');
        if (r.reporterId !== user.id) throw new ServiceError('forbidden', 'Only the reporter can remove a report');
        delete ctx.db.reports[id];
        // Points are given for useful reports only: removing one takes its points back.
        addReputation(ctx, user.id, -REPUTATION_POINTS.report);
        if (ctx.now() - Date.parse(r.createdAt) < UNDO_WINDOW_MS) ctx.limits.reports.refund(user.id);
        ctx.touchContent();
        ctx.emit({ type: 'report.removed', reportId: id });
      }),
  };
}
