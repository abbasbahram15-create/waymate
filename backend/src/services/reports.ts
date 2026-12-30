/**
 * Road reports and traffic (docs/BACKEND_PLAN.md §4 ReportsService, §5 traffic; behaviour reference:
 * src/services/mock/reports.ts). Lifetimes, votes, removal and reputation use the app's own rules
 * (`src/services/rules`), the same code the UI applies optimistically.
 *
 * - `listNear`: live reports of enabled types within the radius (25 km at most), nearest first, never from a
 *   reporter who blocked the viewer, whom the viewer blocked or whose reports the viewer muted (a block made
 *   through a report handle, see profile.ts). Built per viewer (`mine`, `myVote`,
 *   `iThanked`, opaque reporter handle) by `views/reports.ts`.
 * - Votes and thanks lock the report row, so two requests at once cannot count a vote twice.
 * - Area data is polled, not fanned out: only the reporter and the people who voted or thanked get events.
 * - `listTraffic` answers with aggregated stretches of road only: traffic reports (placed on the known road
 *   they are on) plus speed samples of at least 3 different people in one 300 m cell (k-anonymity). Samples
 *   hold no user id (see presence.ts).
 */
import { ServiceError } from '@/services/contracts';
import { CITIES } from '@/services/mock/areas';
import { REPUTATION_POINTS } from '@/services/rules/reputation';
import { applyVote, reportLifetimeMs, shouldRemove } from '@/services/rules/reports';
import type { HazardReport, ID, LatLng, ReportType, ReportVote, TrafficSegment, TrafficSeverity } from '@/services/types';
import { distanceM, isInIraq, lineLengthM, nearestOnLine, sliceLine } from '@/utils/geo';
import { parseInput, schemas } from '@/utils/validation';

import { appConfig, requireEnabled } from '../core/app-config';
import type { RequestContext } from '../core/context';
import { newUuid } from '../core/crypto';
import { requireUuid } from '../core/ids';
import { roadNameAt } from '../core/places';
import { RATE_LIMITS, rateLimit, rateRefund } from '../core/rate-limit';
import { addReputation } from '../ops';
import type { ReportsHandlers } from '../rpc/registry';
import { buildReports, definedOnly, hiddenReporterIds, isReportVisible } from '../views';

/** `listNear` and `listTraffic` never look further than this, whatever radius the app asks for. */
export const MAX_AREA_RADIUS_M = 25_000;
const MAX_REPORTS = 300;
const MAX_SEGMENTS = 200;
/** A just-created report can be undone (SPEC: 4 s) without spending the rate limit. */
const UNDO_WINDOW_MS = 30_000;
/** New reports must be near the reporter's last shared position (when they share one). */
export const REPORT_MAX_DISTANCE_M = 2500;
/** A presence entry older than this says nothing about where the reporter is now. */
const PRESENCE_FRESH_MS = 5 * 60_000;

/** Speed samples older than this are not "traffic now". */
export const TRAFFIC_SAMPLE_WINDOW_MS = 10 * 60_000;
/** A stretch from samples is published only with this many different people (k-anonymity). */
export const TRAFFIC_MIN_CONTRIBUTORS = 3;
/** Average speeds (km/h) at or below which samples mean standstill / heavy / moderate traffic. */
const SAMPLE_SPEED_KMH: Record<TrafficSeverity, number> = { standstill: 8, heavy: 20, moderate: 32 };
const SEVERITY_SPEED_KMH: Record<TrafficSeverity, number> = { moderate: 28, heavy: 14, standstill: 4 };
const FREE_FLOW_KMH = 45;
/** A traffic report is drawn on the road within this distance; half this length of road on each side. */
const ROAD_SNAP_M = 150;
const REPORT_SEGMENT_HALF_M = 350;
const SAMPLE_SEGMENT_HALF_M = 150;
/** A sample cell (300 m) is drawn on the road within this distance of its centre. */
const CELL_ROAD_SNAP_M = 250;

// --- helpers ----------------------------------------------------------------------------------

function area(center: unknown, radiusM: unknown): { center: LatLng; radiusM: number } {
  return {
    center: parseInput(schemas.latLng, center),
    radiusM: Math.min(parseInput(schemas.radiusM, radiusM), MAX_AREA_RADIUS_M),
  };
}

/** Everyone whose screens show this report: its reporter and the people who voted on it or thanked it. */
async function reportAudience(ctx: RequestContext, reportId: ID): Promise<ID[]> {
  const rows = await ctx.tx<{ id: ID }[]>`
    select reporter_id as id from app.reports where id = ${reportId}::uuid
    union select user_id from app.report_votes where report_id = ${reportId}::uuid
    union select user_id from app.report_thanks where report_id = ${reportId}::uuid`;
  return rows.map((r) => r.id);
}

/**
 * Locks a report the viewer may see (live, enabled type, reporter not blocked either way or muted by the viewer, own reports always):
 * anything else is "gone". Returns the reporter.
 */
async function lockVisibleReport(ctx: RequestContext, viewer: ID, reportId: ID): Promise<{ reporterId: ID }> {
  const [row] = await ctx.tx<{ reporter_id: ID; type: ReportType; removed_at: string | null; expires_at: string }[]>`
    select reporter_id, type, removed_at, expires_at from app.reports where id = ${reportId}::uuid for update`;
  if (row) {
    const [enabled, hidden] = await Promise.all([appConfig(ctx, 'enabled_report_types'), hiddenReporterIds(ctx, viewer)]);
    if (isReportVisible(row, viewer, ctx.now(), enabled, hidden)) return { reporterId: row.reporter_id };
  }
  throw new ServiceError('not_found', 'Report is gone');
}

async function viewOf(ctx: RequestContext, viewer: ID, reportId: ID): Promise<HazardReport> {
  const view = (await buildReports(ctx, viewer, [reportId])).get(reportId);
  if (!view) throw new ServiceError('not_found', 'Report is gone');
  return view;
}

// --- traffic ----------------------------------------------------------------------------------

const ROADS: readonly { line: LatLng[] }[] = CITIES.flatMap((city) => (city.roads ?? []).filter((r) => r.line.length >= 2));

/** The part of the nearest known road within `snapM` of `p`, `halfM` metres to each side of `p`'s position. */
function roadStretch(p: LatLng, snapM: number, halfM: number): LatLng[] | null {
  let best: { line: LatLng[]; alongM: number; offsetM: number } | null = null;
  for (const road of ROADS) {
    const hit = nearestOnLine(road.line, p);
    if (hit.offsetM <= snapM && (!best || hit.offsetM < best.offsetM)) best = { line: road.line, alongM: hit.alongM, offsetM: hit.offsetM };
  }
  if (!best) return null;
  const length = lineLengthM(best.line);
  const stretch = sliceLine(best.line, Math.max(0, best.alongM - halfM), Math.min(length, best.alongM + halfM));
  return stretch.length >= 2 ? stretch : null;
}

function segmentOf(id: ID, severity: TrafficSeverity, geometry: LatLng[], speedKmh: number, updatedAt: string): TrafficSegment {
  const meters = lineLengthM(geometry);
  const delayS = Math.max(0, Math.round(meters / (speedKmh / 3.6) - meters / (FREE_FLOW_KMH / 3.6)));
  return definedOnly({ id, severity, geometry, speedKmh, delayS, updatedAt });
}

function severityOfSubtype(subtype: string | null): TrafficSeverity {
  if (subtype === 'traffic_heavy') return 'heavy';
  if (subtype === 'traffic_standstill') return 'standstill';
  return 'moderate';
}

function severityOfSpeed(kmh: number): TrafficSeverity | null {
  if (kmh <= SAMPLE_SPEED_KMH.standstill) return 'standstill';
  if (kmh <= SAMPLE_SPEED_KMH.heavy) return 'heavy';
  if (kmh <= SAMPLE_SPEED_KMH.moderate) return 'moderate';
  return null;
}

async function trafficNear(ctx: RequestContext, viewer: ID | null, center: LatLng, radiusM: number): Promise<TrafficSegment[]> {
  const point = ctx.tx`st_makepoint(${center.longitude}::float8, ${center.latitude}::float8)::geography`;
  const reach = radiusM + 1000;
  const now = ctx.nowIso();
  const out: TrafficSegment[] = [];

  // 1. Traffic reports, drawn on the known road they are on.
  if ((await appConfig(ctx, 'enabled_report_types')).includes('traffic')) {
    const reports = await ctx.tx<{ id: ID; subtype: string | null; lat: number; lng: number; created_at: string; last_confirmed_at: string | null }[]>`
      select r.id, r.subtype, r.lat, r.lng, r.created_at, r.last_confirmed_at
      from app.reports r
      where r.type = 'traffic' and r.removed_at is null and r.expires_at > ${now}::timestamptz
        and st_dwithin(r.geog, ${point}, ${reach}::float8)
        and (r.reporter_id = ${viewer}::uuid or not (
          exists (
            select 1 from app.user_blocks b
            where (b.blocker_id = ${viewer}::uuid and b.blocked_id = r.reporter_id)
               or (b.blocker_id = r.reporter_id and b.blocked_id = ${viewer}::uuid))
          or exists (select 1 from app.report_mutes m where m.user_id = ${viewer}::uuid and m.muted_id = r.reporter_id)))
      order by r.created_at desc
      limit ${MAX_SEGMENTS}::int`;
    for (const r of reports) {
      const geometry = roadStretch({ latitude: r.lat, longitude: r.lng }, ROAD_SNAP_M, REPORT_SEGMENT_HALF_M);
      if (!geometry) continue;
      const severity = severityOfSubtype(r.subtype);
      out.push(segmentOf(`report:${r.id}`, severity, geometry, SEVERITY_SPEED_KMH[severity], r.last_confirmed_at ?? r.created_at));
    }
  }

  // 2. Speed samples: only cells with at least 3 different people (the samples hold no user id).
  const cells = await ctx.tx<{ cell: string; lat: number; lng: number; speed: number; at: string; people: number }[]>`
    select cell, max(cell_lat) as lat, max(cell_lng) as lng, avg(speed_kmh)::float8 as speed,
           max(sampled_at) as at, count(distinct contributor)::int as people
    from app.traffic_samples
    where sampled_at > ${ctx.nowIso(-TRAFFIC_SAMPLE_WINDOW_MS)}::timestamptz and sampled_at <= ${now}::timestamptz
      and st_dwithin(geog, ${point}, ${reach}::float8)
    group by cell, floor(extract(epoch from sampled_at) / 3600)
    having count(distinct contributor) >= ${TRAFFIC_MIN_CONTRIBUTORS}::int`;
  const bestByCell = new Map<string, (typeof cells)[number]>();
  for (const c of cells) {
    const known = bestByCell.get(c.cell);
    if (!known || c.people > known.people) bestByCell.set(c.cell, c);
  }
  for (const c of bestByCell.values()) {
    const severity = severityOfSpeed(c.speed);
    if (!severity) continue;
    const geometry = roadStretch({ latitude: c.lat, longitude: c.lng }, CELL_ROAD_SNAP_M, SAMPLE_SEGMENT_HALF_M);
    if (!geometry) continue;
    out.push(segmentOf(`samples:${c.cell}`, severity, geometry, Math.max(1, Math.round(c.speed)), c.at));
  }

  // 3. Stretches written by a job or by staff.
  const stored = await ctx.tx<
    { id: ID; severity: TrafficSeverity; speed_kmh: number | null; delay_s: number | null; updated_at: string; geo: string }[]
  >`
    select id, severity, speed_kmh, delay_s, updated_at, st_asgeojson(path::geometry) as geo
    from app.traffic_segments
    where expires_at > ${now}::timestamptz and st_dwithin(path, ${point}, ${reach}::float8)
    limit ${MAX_SEGMENTS}::int`;
  for (const s of stored) {
    const { coordinates } = JSON.parse(s.geo) as { coordinates: [number, number][] };
    out.push(
      definedOnly({
        id: s.id,
        severity: s.severity,
        geometry: coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
        speedKmh: s.speed_kmh ?? undefined,
        delayS: s.delay_s ?? undefined,
        updatedAt: s.updated_at,
      }),
    );
  }

  return out
    .filter((t) => t.geometry.some((p) => distanceM(center, p) <= radiusM))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, MAX_SEGMENTS);
}

// --- handlers ---------------------------------------------------------------------------------

export const reportsHandlers: ReportsHandlers = {
  listNear: {
    // Reading the map works signed out (as in the demo); blocks apply once the viewer is known.
    auth: 'public',
    async run(ctx, centerArg, radiusArg) {
      const q = area(centerArg, radiusArg);
      const viewer = ctx.viewerId;
      const enabled = await appConfig(ctx, 'enabled_report_types');
      const rows = await ctx.tx<{ id: ID }[]>`
        select r.id
        from app.reports r
        where r.removed_at is null and r.expires_at > ${ctx.nowIso()}::timestamptz
          and r.type = any(${enabled}::text[])
          and st_dwithin(r.geog, st_makepoint(${q.center.longitude}::float8, ${q.center.latitude}::float8)::geography, ${q.radiusM}::float8)
          and (r.reporter_id = ${viewer}::uuid or not (
            exists (
              select 1 from app.user_blocks b
              where (b.blocker_id = ${viewer}::uuid and b.blocked_id = r.reporter_id)
                 or (b.blocker_id = r.reporter_id and b.blocked_id = ${viewer}::uuid))
            or exists (select 1 from app.report_mutes m where m.user_id = ${viewer}::uuid and m.muted_id = r.reporter_id)))
        order by st_distance(r.geog, st_makepoint(${q.center.longitude}::float8, ${q.center.latitude}::float8)::geography), r.created_at desc
        limit ${MAX_REPORTS}::int`;
      const views = await buildReports(ctx, viewer, rows.map((r) => r.id));
      return rows.flatMap((r) => {
        const view = views.get(r.id);
        return view ? [view] : [];
      });
    },
  },

  listTraffic: {
    auth: 'public',
    async run(ctx, centerArg, radiusArg) {
      const q = area(centerArg, radiusArg);
      return trafficNear(ctx, ctx.viewerId, q.center, q.radiusM);
    },
  },

  create: {
    auth: 'user',
    idempotent: true,
    async run(ctx, inputArg) {
      const viewer = ctx.requireViewer();
      const data = parseInput(schemas.newReport, inputArg);
      await requireEnabled(ctx, 'reports_enabled', 'Reports are paused');
      if (!(await appConfig(ctx, 'enabled_report_types')).includes(data.type)) {
        throw new ServiceError('invalid_input', 'Report type is not available', { details: { field: 'type' } });
      }
      if (!isInIraq(data.location)) {
        throw new ServiceError('invalid_input', 'The report must be inside Iraq', { details: { field: 'location' } });
      }
      // Against fake reports from far away: once the reporter shares a position, the report must be near it.
      const [presence] = await ctx.tx<{ cell_lat: number; cell_lng: number }[]>`
        select cell_lat, cell_lng from app.presence
        where user_id = ${viewer}::uuid and last_seen_at > ${ctx.nowIso(-PRESENCE_FRESH_MS)}::timestamptz`;
      if (presence && distanceM({ latitude: presence.cell_lat, longitude: presence.cell_lng }, data.location) > REPORT_MAX_DISTANCE_M) {
        throw new ServiceError('invalid_input', 'The report is too far from your position', { details: { field: 'location' } });
      }
      await rateLimit(ctx, `report:${viewer}`, RATE_LIMITS.reports, 'Too many reports');

      const id = newUuid();
      const now = ctx.nowIso();
      await ctx.tx`
        insert into app.reports
          (id, reporter_id, type, subtype, lat, lng, heading, road_name, note, created_at, expires_at)
        values (
          ${id}::uuid, ${viewer}::uuid, ${data.type}, ${data.subtype ?? null}, ${data.location.latitude}::float8,
          ${data.location.longitude}::float8, ${data.heading ?? null}::real, ${roadNameAt(data.location, ctx.lang) ?? null},
          ${data.note ?? null}, ${now}::timestamptz, ${ctx.nowIso(reportLifetimeMs(data.type))}::timestamptz)`;
      await addReputation(ctx, viewer, REPUTATION_POINTS.report);
      ctx.emit([viewer], { type: 'report.upserted', reportId: id });
      return viewOf(ctx, viewer, id);
    },
  },

  vote: {
    auth: 'user',
    async run(ctx, reportIdArg, voteArg) {
      const viewer = ctx.requireViewer();
      const reportId = requireUuid(parseInput(schemas.id, reportIdArg), 'Report');
      const vote: ReportVote = parseInput(schemas.reportVote, voteArg);
      const { reporterId } = await lockVisibleReport(ctx, viewer, reportId);
      if (reporterId === viewer) throw new ServiceError('forbidden', 'You cannot vote on your own report');

      const [earlier] = await ctx.tx<{ vote: ReportVote; extended: boolean }[]>`
        select vote, extended from app.report_votes where report_id = ${reportId}::uuid and user_id = ${viewer}::uuid`;
      if (earlier?.vote === vote) return viewOf(ctx, viewer, reportId);

      // A "still there" extends the report only the first time this person confirms it.
      const extend = vote === 'still_there' && !earlier?.extended;
      const next = applyVote(await viewOf(ctx, viewer, reportId), vote, ctx.now(), earlier?.vote, { extend });
      const remove = shouldRemove(next);
      await ctx.tx`
        update app.reports set
          still_there_count = ${next.stillThereCount}::int, not_there_count = ${next.notThereCount}::int,
          expires_at = ${next.expiresAt}::timestamptz,
          last_confirmed_at = coalesce(${next.lastConfirmedAt ?? null}::timestamptz, last_confirmed_at),
          removed_at = case when ${remove}::boolean then ${ctx.nowIso()}::timestamptz else removed_at end,
          removed_reason = case when ${remove}::boolean then 'voted_away' else removed_reason end
        where id = ${reportId}::uuid`;
      await ctx.tx`
        insert into app.report_votes (report_id, user_id, vote, extended, created_at, updated_at)
        values (${reportId}::uuid, ${viewer}::uuid, ${vote}, ${extend}::boolean, ${ctx.nowIso()}::timestamptz, ${ctx.nowIso()}::timestamptz)
        on conflict (report_id, user_id) do update
        set vote = excluded.vote, extended = app.report_votes.extended or excluded.extended, updated_at = excluded.updated_at`;
      // The reporter's point for a confirmation goes when the vote changes, so flipping earns nothing.
      if (earlier?.vote === 'still_there') await addReputation(ctx, reporterId, -REPUTATION_POINTS.stillThere);
      if (vote === 'still_there') await addReputation(ctx, reporterId, REPUTATION_POINTS.stillThere);
      ctx.emit(await reportAudience(ctx, reportId), remove ? { type: 'report.removed', reportId } : { type: 'report.upserted', reportId });
      // Also for a report this vote removed: the caller gets its final counts.
      return viewOf(ctx, viewer, reportId);
    },
  },

  thank: {
    auth: 'user',
    async run(ctx, reportIdArg) {
      const viewer = ctx.requireViewer();
      const reportId = requireUuid(parseInput(schemas.id, reportIdArg), 'Report');
      const { reporterId } = await lockVisibleReport(ctx, viewer, reportId);
      if (reporterId === viewer) throw new ServiceError('forbidden', 'You cannot thank yourself');
      const inserted = await ctx.tx<{ user_id: ID }[]>`
        insert into app.report_thanks (report_id, user_id, created_at)
        values (${reportId}::uuid, ${viewer}::uuid, ${ctx.nowIso()}::timestamptz)
        on conflict do nothing
        returning user_id`;
      if (inserted.length) {
        await ctx.tx`update app.reports set thanks_count = thanks_count + 1 where id = ${reportId}::uuid`;
        await addReputation(ctx, reporterId, REPUTATION_POINTS.thanks);
        ctx.emit(await reportAudience(ctx, reportId), { type: 'report.upserted', reportId });
      }
      return viewOf(ctx, viewer, reportId);
    },
  },

  remove: {
    auth: 'user',
    async run(ctx, reportIdArg) {
      const viewer = ctx.requireViewer();
      const reportId = requireUuid(parseInput(schemas.id, reportIdArg), 'Report');
      const [row] = await ctx.tx<{ reporter_id: ID; created_at: string; removed_at: string | null }[]>`
        select reporter_id, created_at, removed_at from app.reports where id = ${reportId}::uuid for update`;
      if (!row || row.removed_at) throw new ServiceError('not_found', 'Report is gone');
      if (row.reporter_id !== viewer) throw new ServiceError('forbidden', 'Only the reporter can remove a report');
      const audience = await reportAudience(ctx, reportId);
      await ctx.tx`
        update app.reports set removed_at = ${ctx.nowIso()}::timestamptz, removed_reason = 'reporter' where id = ${reportId}::uuid`;
      // Points are given for useful reports only: removing one takes its points back.
      await addReputation(ctx, viewer, -REPUTATION_POINTS.report);
      if (ctx.now() - Date.parse(row.created_at) < UNDO_WINDOW_MS) await rateRefund(ctx, `report:${viewer}`);
      ctx.emit(audience, { type: 'report.removed', reportId });
    },
  },
};
