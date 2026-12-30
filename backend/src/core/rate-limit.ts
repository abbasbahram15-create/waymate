/**
 * Sliding-window rate limits stored in Postgres (`app.rate_hits`), with the same answers as the app's
 * in-memory limiter (`src/utils/rate-limit.ts`) that the demo backend uses. A hit is part of the request's
 * transaction: a request that fails afterwards records nothing, and rejected attempts are never recorded,
 * so hammering a button does not extend the wait. Requests for the same key queue on an advisory lock.
 *
 * Keys never contain a phone number or IP address: callers pass HMACs (`otp:hour:<phoneHash>`).
 */
import { ServiceError } from '@/services/contracts';
import type { RateResult, RateRule } from '@/utils/rate-limit';

import type { RequestContext } from './context';

export type { RateResult, RateRule };

/** The limits of docs/SPEC.md §7.4 and docs/BACKEND_PLAN.md §4. */
export const RATE_LIMITS = {
  /** Road reports: 1 / 30 s and 10 / hour per user. */
  reports: [
    { limit: 1, windowMs: 30_000 },
    { limit: 10, windowMs: 3_600_000 },
  ],
  /** Chat messages: 20 / minute per user. */
  messages: [{ limit: 20, windowMs: 60_000 }],
  /** Login codes: 1 / 60 s per number (one switch of channel is allowed on top). */
  codeResend: [{ limit: 1, windowMs: 60_000 }],
  /** Login codes: 5 / hour per number. */
  codeHourly: [{ limit: 5, windowMs: 3_600_000 }],
  /** Login codes: 30 / hour per IP address, against SMS pumping across many numbers. */
  codeIpHourly: [{ limit: 30, windowMs: 3_600_000 }],
  /** Reports about users: 10 / hour per user. */
  userReports: [{ limit: 10, windowMs: 3_600_000 }],
  /** Verification document uploads: 20 / day per user. */
  uploads: [{ limit: 20, windowMs: 86_400_000 }],
  /** Booking requests: 30 / hour per rider (spam guard; the contract sets no number). */
  bookingRequests: [{ limit: 30, windowMs: 3_600_000 }],
  /** New trips: 40 / day per driver (spam guard). */
  tripPosts: [{ limit: 40, windowMs: 86_400_000 }],
  /** Location updates: 1 / 4 s per user (the app sends about one per 5–10 s). */
  locationUpdates: [{ limit: 1, windowMs: 4_000 }],
  /** Typing signals (both "typing" and "stopped"): 60 / minute per user. Over the limit they are dropped silently. */
  typing: [{ limit: 60, windowMs: 60_000 }],
  /** Driver searches (`rides.listNearbyDrivers`): 30 / minute per user. */
  driverSearches: [{ limit: 30, windowMs: 60_000 }],
  /** New profile photos: 20 / day per user. */
  avatarUpdates: [{ limit: 20, windowMs: 86_400_000 }],
  /** Block and unblock calls together: 30 / hour per user (they must not work as a lookup tool). */
  blocks: [{ limit: 30, windowMs: 3_600_000 }],
  /** Wrong login codes: 5 / 15 minutes per number, whichever code they were typed for; then the number is locked. */
  codeWrongGuesses: [{ limit: 5, windowMs: 15 * 60_000 }],
} as const satisfies Record<string, readonly RateRule[]>;

/** Hits older than this are deleted by the cleanup job (longest window + margin). */
export const RATE_HITS_KEEP_MS = 25 * 3_600_000;

function evaluate(times: readonly number[], rules: readonly RateRule[], now: number): RateResult {
  let waitMs = 0;
  for (const rule of rules) {
    const inWindow = times.filter((t) => now - t < rule.windowMs);
    if (inWindow.length >= rule.limit) {
      // The oldest hit that must leave the window before one more fits.
      const oldest = inWindow[inWindow.length - rule.limit];
      waitMs = Math.max(waitMs, oldest + rule.windowMs - now);
    }
  }
  return waitMs > 0 ? { ok: false, retryAfterS: Math.max(1, Math.ceil(waitMs / 1000)) } : { ok: true };
}

async function hitsOf(ctx: RequestContext, key: string, rules: readonly RateRule[]): Promise<number[]> {
  const longest = Math.max(0, ...rules.map((r) => r.windowMs));
  await ctx.tx`select pg_advisory_xact_lock(hashtextextended(${`rate:${key}`}, 0))`;
  const rows = await ctx.tx<{ at: string }[]>`
    select at from app.rate_hits
    where key = ${key} and at > ${ctx.nowIso(-longest)}::timestamptz and at <= ${ctx.nowIso()}::timestamptz
    order by at`;
  return rows.map((r) => Date.parse(r.at));
}

/** Records a hit when allowed. */
export async function rateHit(ctx: RequestContext, key: string, rules: readonly RateRule[]): Promise<RateResult> {
  const result = evaluate(await hitsOf(ctx, key, rules), rules, ctx.now());
  if (result.ok) await ctx.tx`insert into app.rate_hits (key, at) values (${key}, ${ctx.nowIso()}::timestamptz)`;
  return result;
}

/** Same answer as `rateHit` without recording anything. */
export async function rateCheck(ctx: RequestContext, key: string, rules: readonly RateRule[]): Promise<RateResult> {
  return evaluate(await hitsOf(ctx, key, rules), rules, ctx.now());
}

/** Gives back the latest hit of `key` (the action was undone right away). */
export async function rateRefund(ctx: RequestContext, key: string): Promise<void> {
  await ctx.tx`
    delete from app.rate_hits
    where ctid = (select ctid from app.rate_hits where key = ${key} order by at desc limit 1)`;
}

/** Records a hit or throws `rate_limited` with the wait in `retryAfterS`. */
export async function rateLimit(
  ctx: RequestContext,
  key: string,
  rules: readonly RateRule[],
  message = 'Too many requests',
): Promise<void> {
  const result = await rateHit(ctx, key, rules);
  if (!result.ok) throw new ServiceError('rate_limited', message, { retryAfterS: result.retryAfterS });
}
