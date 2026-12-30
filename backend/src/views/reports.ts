/**
 * Road reports for one viewer. Mirrors `reportView` / `resolveUserRef` in src/services/mock/views.ts:
 * the reporter appears as a public alias ("Noor H."), and their id only to themself; everyone else gets the
 * opaque handle `reporter:<reportId>`, which `block` and `reportUser` accept.
 */
import type { HazardReport, ID, PublicProfile, ReportSubtype } from '@/services/types';
import { carColors } from '@/theme/tokens';
import { publicAlias } from '@/utils/privacy';

import type { RequestContext } from '../core/context';
import { appConfig } from '../core/app-config';
import { ServiceError } from '../core/errors';
import { isUuid, REPORTER_HANDLE_PREFIX, requireUuid } from '../core/ids';
import { roadNameAt } from '../core/places';
import { serverText } from '../core/texts';
import { hiddenReporterIds } from './blocks';
import { nameOf } from './people';
import { loadReports, type ReportRow, type UserRow } from './rows';
import { definedOnly, msOf, point } from './shared';

/** The alias a report shows for its reporter ("Noor H."), "Deleted user" for a deleted account. */
function reporterAlias(ctx: RequestContext, reporter: Pick<UserRow, 'display_name' | 'alt_names' | 'deleted_at'>): string {
  return reporter.deleted_at ? serverText('deletedUser', ctx.lang) : publicAlias(nameOf(ctx, reporter));
}

/**
 * A muted reporter as the muter's blocked list shows them: the id of the report they pressed "block" on, the
 * alias and colour that report shows, and nothing else that identifies the person (no photo, no other names,
 * no rating, no real member-since date: that is the date of the mute).
 */
export function mutedReporterView(ctx: RequestContext, reporter: UserRow, viaReportId: ID, mutedAt: string): PublicProfile {
  return {
    id: `${REPORTER_HANDLE_PREFIX}${viaReportId}`,
    displayName: reporterAlias(ctx, reporter),
    avatarColor: reporter.avatar_color || carColors.grey,
    rating: null,
    ratingCount: 0,
    isDriver: false,
    driverVerified: false,
    memberSince: mutedAt,
    languages: [],
    reputation: 0,
  };
}

export function reportView(ctx: RequestContext, r: ReportRow, viewerId: ID | null): HazardReport {
  const location = point(r.lat, r.lng);
  const reporter = { display_name: r.reporter_name, alt_names: r.reporter_alt_names, deleted_at: r.reporter_deleted_at };
  const mine = viewerId !== null && viewerId === r.reporter_id;
  return definedOnly({
    id: r.id,
    type: r.type,
    subtype: (r.subtype ?? undefined) as ReportSubtype | undefined,
    location,
    heading: r.heading ?? undefined,
    roadName: roadNameAt(location, ctx.lang) ?? r.road_name ?? undefined,
    note: r.note ?? undefined,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    lastConfirmedAt: r.last_confirmed_at ?? undefined,
    reporter: {
      id: mine ? r.reporter_id : `${REPORTER_HANDLE_PREFIX}${r.id}`,
      alias: reporterAlias(ctx, reporter),
      reputation: r.reporter_deleted_at ? 0 : r.reporter_reputation,
      avatarColor: r.reporter_avatar_color || carColors.grey,
    },
    stillThereCount: r.still_there_count,
    notThereCount: r.not_there_count,
    thanksCount: r.thanks_count,
    myVote: viewerId ? (r.my_vote ?? undefined) : undefined,
    iThanked: viewerId ? r.i_thanked : false,
    mine,
  });
}

/** Report views by id for `viewerId`, whatever their state (the caller decides what is visible). */
export async function buildReports(ctx: RequestContext, viewerId: ID | null, ids: Iterable<ID | null | undefined>): Promise<Map<ID, HazardReport>> {
  const rows = await loadReports(ctx, viewerId, ids);
  return new Map([...rows].map(([id, r]) => [id, reportView(ctx, r, viewerId)]));
}

/**
 * Report views by id that `viewerId` may see now: not removed, not expired, of an enabled type, and the
 * reporter not blocked either way and not muted by the viewer (their own reports always). Others are left out.
 */
export async function buildVisibleReports(
  ctx: RequestContext,
  viewerId: ID | null,
  ids: Iterable<ID | null | undefined>,
): Promise<Map<ID, HazardReport>> {
  const [rows, enabled, hidden] = await Promise.all([
    loadReports(ctx, viewerId, ids),
    appConfig(ctx, 'enabled_report_types'),
    hiddenReporterIds(ctx, viewerId),
  ]);
  const now = ctx.now();
  const out = new Map<ID, HazardReport>();
  for (const [id, r] of rows) {
    if (!isReportVisible(r, viewerId, now, enabled, hidden)) continue;
    out.set(id, reportView(ctx, r, viewerId));
  }
  return out;
}

export function isReportVisible(
  r: Pick<ReportRow, 'type' | 'removed_at' | 'expires_at' | 'reporter_id'>,
  viewerId: ID | null,
  nowMs: number,
  enabledTypes: readonly string[],
  hidden: ReadonlySet<ID>,
): boolean {
  if (r.removed_at || msOf(r.expires_at) <= nowMs || !enabledTypes.includes(r.type)) return false;
  return r.reporter_id === viewerId || !hidden.has(r.reporter_id);
}

/**
 * The user a block or user report refers to: a real user id, or the handle of a report's reporter
 * (`reporter:<reportId>`). A removed report's handle, or anything that cannot be an id, is `not_found`.
 */
export async function resolveUserRef(ctx: RequestContext, ref: unknown): Promise<ID> {
  if (typeof ref === 'string' && ref.startsWith(REPORTER_HANDLE_PREFIX)) {
    const reportId = ref.slice(REPORTER_HANDLE_PREFIX.length);
    if (!isUuid(reportId)) throw new ServiceError('not_found', 'Report is gone');
    const [row] = await ctx.tx<{ reporter_id: ID }[]>`
      select reporter_id from app.reports where id = ${reportId.toLowerCase()}::uuid and removed_at is null`;
    if (!row) throw new ServiceError('not_found', 'Report is gone');
    return row.reporter_id;
  }
  return requireUuid(ref, 'User');
}
