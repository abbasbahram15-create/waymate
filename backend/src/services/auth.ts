/**
 * Sign-in with one-time codes (docs/BACKEND_PLAN.md §7): same rules as the demo backend
 * (src/services/mock/auth.ts) — 1 code / 60 s per number (one switch of channel allowed), 5 / hour per number,
 * codes live 300 s, only the newest code of a number is valid, 5 wrong codes (for one code, or 5 within 15 minutes
 * over all of the number's codes) lock the number for 15 minutes, and during a lockout every try says how long
 * to wait. Plus 30 codes / hour per IP address.
 *
 * Codes are sent in the background after the request commits (`ctx.inBackground`), so the answer never waits for the
 * provider and takes the same time for every number; a code that could not be sent is withdrawn (`sendCode`).
 *
 * Codes and phone numbers are stored as HMACs with the server's pepper; sessions as SHA-256 of an opaque
 * token that only the phone holds. Answers never reveal whether a number has an account.
 */
import { ServiceError } from '@/services/contracts';
import type { LanguageCode, OtpChannel, Session } from '@/services/types';
import { avatarColors } from '@/theme/tokens';
import { parseInput, schemas } from '@/utils/validation';

import { appConfig, requireEnabled } from '../core/app-config';
import type { RequestContext, ServerDeps } from '../core/context';
import { hmacHex, newUuid, randomDigits, randomIndex, randomToken, sha256Hex, timingSafeEqual } from '../core/crypto';
import { keepWrites } from '../core/errors';
import { isUuid } from '../core/ids';
import { RATE_LIMITS, rateCheck, rateHit, rateLimit } from '../core/rate-limit';
import type { AuthHandlers } from '../rpc/registry';
import { deleteAccount } from './account-deletion';

export const CODE_TTL_S = 300;
export const RESEND_S = 60;
export const MAX_CODE_ATTEMPTS = 5;
export const LOCKOUT_S = 15 * 60;

export function phoneHash(ctx: RequestContext, phone: string): Promise<string> {
  return hmacHex(ctx.config.pepper, `phone:${phone}`);
}

function codeHash(ctx: RequestContext, requestId: string, code: string): Promise<string> {
  return hmacHex(ctx.config.pepper, `otp:${requestId}:${code}`);
}

/** Seconds left of a lockout of this number (0 = none). */
async function lockoutLeftS(ctx: RequestContext, hash: string): Promise<number> {
  const [row] = await ctx.tx<{ locked_until: string }[]>`
    select locked_until from app.otp_lockouts where phone_hash = ${hash}`;
  if (!row) return 0;
  return Math.max(0, Math.ceil((Date.parse(row.locked_until) - ctx.now()) / 1000));
}

function optionsArg(value: unknown): { channel?: unknown } {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ServiceError('invalid_input', 'Invalid options');
  }
  return value as { channel?: unknown };
}

async function startSession(ctx: RequestContext, userId: string): Promise<Session> {
  const token = randomToken();
  const expiresAt = ctx.nowIso(ctx.config.sessionTtlDays * 86_400_000);
  await ctx.tx`
    insert into app.sessions (id, user_id, token_hash, created_at, last_seen_at, expires_at)
    values (${newUuid()}, ${userId}, ${await sha256Hex(token)}, ${ctx.nowIso()}::timestamptz,
            ${ctx.nowIso()}::timestamptz, ${expiresAt}::timestamptz)`;
  return { userId, token, expiresAt };
}

/**
 * Delivers one code (a background task of `requestCode`). If the provider fails, the code is withdrawn so it can
 * never be used, and the resend wait it started is removed, so the person can ask again at once. The hourly count
 * stays: a failing provider must not be a way around it. Both happen in one short transaction of their own.
 */
async function sendCode(
  deps: ServerDeps,
  c: { requestId: string; phone: string; code: string; channel: OtpChannel; lang: LanguageCode; at: string; resendKey: string },
): Promise<void> {
  let used: OtpChannel;
  try {
    used = (await deps.otp.send({ phone: c.phone, code: c.code, channel: c.channel, lang: c.lang })).channel;
  } catch (e) {
    deps.logger.error('otp delivery failed', { channel: c.channel, error: e });
    await deps.db.begin(async (tx) => {
      await tx`
        update app.otp_requests set replaced_at = ${c.at}::timestamptz
        where id = ${c.requestId}::uuid and consumed_at is null and replaced_at is null`;
      await tx`delete from app.rate_hits where key = ${c.resendKey} and at = ${c.at}::timestamptz`;
    });
    return;
  }
  // The provider fell back to another channel: the stored channel decides what a later "switch" may do.
  if (used !== c.channel) await deps.db`update app.otp_requests set channel = ${used} where id = ${c.requestId}::uuid`;
}

export const authHandlers: AuthHandlers = {
  getSession: {
    auth: 'public',
    async run(ctx) {
      if (!ctx.viewerId || !ctx.info.token || !ctx.sessionExpiresAt) return null;
      return { userId: ctx.viewerId, token: ctx.info.token, expiresAt: ctx.sessionExpiresAt };
    },
  },

  requestCode: {
    auth: 'public',
    async run(ctx, phoneArg, optsArg) {
      const phone = parseInput(schemas.phone, phoneArg);
      const channel: OtpChannel = parseInput(schemas.otpChannel, optionsArg(optsArg).channel ?? 'whatsapp');
      const hash = await phoneHash(ctx, phone);

      const locked = await lockoutLeftS(ctx, hash);
      if (locked > 0) throw new ServiceError('too_many_attempts', 'Number locked', { retryAfterS: locked });

      const [previous] = await ctx.tx<{ channel: OtpChannel; switched: boolean }[]>`
        select channel, switched from app.otp_requests
        where phone_hash = ${hash} and consumed_at is null and replaced_at is null
        order by created_at desc limit 1`;
      // "Send by SMS instead" right after a WhatsApp code is allowed once; it still counts per hour.
      const channelSwitch = previous !== undefined && previous.channel !== channel && !previous.switched;
      const resendKey = `otp:resend:${hash}`;
      if (!channelSwitch) {
        const resend = await rateCheck(ctx, resendKey, RATE_LIMITS.codeResend);
        if (!resend.ok) throw new ServiceError('rate_limited', 'Wait before asking again', { retryAfterS: resend.retryAfterS });
      }
      const hourly = await rateHit(ctx, `otp:hour:${hash}`, RATE_LIMITS.codeHourly);
      if (!hourly.ok) throw new ServiceError('rate_limited', 'Too many code requests', { retryAfterS: hourly.retryAfterS });
      if (ctx.info.ipHash) {
        await rateLimit(ctx, `otp:ip:${ctx.info.ipHash}`, RATE_LIMITS.codeIpHourly, 'Too many code requests');
      }
      if (!channelSwitch) await rateHit(ctx, resendKey, RATE_LIMITS.codeResend);

      // A paused sign-up only affects numbers without an account (an emergency switch, §11). The answer must not
      // tell the two kinds of number apart, or anyone could look up whether a number has an account: such a
      // number gets the normal answer (and keeps its rate hits), but nothing is sent. `verifyCode` refuses later.
      const [existing] = await ctx.tx<{ id: string }[]>`
        select id from app.users where phone_e164 = ${phone} and deleted_at is null`;
      const pausedSignUp = !existing && !(await appConfig(ctx, 'signups_enabled'));

      // Only the newest code of a number is valid.
      await ctx.tx`
        update app.otp_requests set replaced_at = ${ctx.nowIso()}::timestamptz
        where phone_hash = ${hash} and consumed_at is null and replaced_at is null`;

      const requestId = newUuid();
      const reviewerCode = ctx.config.reviewerLogins.get(phone);
      const code = reviewerCode ?? randomDigits(6);
      await ctx.tx`
        insert into app.otp_requests
          (id, phone_hash, phone_e164, code_hash, channel, attempts, switched, ip_hash, created_at, expires_at)
        values (${requestId}, ${hash}, ${phone}, ${await codeHash(ctx, requestId, code)}, ${channel}, 0,
                ${channelSwitch || (previous?.switched ?? false)}, ${ctx.info.ipHash},
                ${ctx.nowIso()}::timestamptz, ${ctx.nowIso(CODE_TTL_S * 1000)}::timestamptz)`;

      // Sent after the commit, in the background: waiting for the provider inside the request would keep a
      // transaction (and its transaction id, which holds back everyone's realtime events) open for as long as the
      // provider takes, and would make numbers with an account answer slower than numbers without one. A paused
      // sign-up of a new number and reviewer logins send nothing.
      if (!reviewerCode && !pausedSignUp) {
        const at = ctx.nowIso();
        ctx.inBackground('otp.send', () => sendCode(ctx.deps, { requestId, phone, code, channel, lang: ctx.lang, at, resendKey }));
      }
      return { requestId, expiresInS: CODE_TTL_S, resendInS: RESEND_S, channel };
    },
  },

  verifyCode: {
    auth: 'public',
    async run(ctx, requestIdArg, codeArg) {
      const requestId = parseInput(schemas.id, requestIdArg);
      const digits = parseInput(schemas.otpCode, codeArg);
      if (!isUuid(requestId)) throw new ServiceError('code_expired', 'Unknown or replaced code');
      const [request] = await ctx.tx<
        {
          phone_hash: string;
          phone_e164: string;
          code_hash: string;
          attempts: number;
          expires_at: string;
          consumed_at: string | null;
          replaced_at: string | null;
        }[]
      >`
        select phone_hash, phone_e164, code_hash, attempts, expires_at, consumed_at, replaced_at
        from app.otp_requests where id = ${requestId} for update`;
      if (!request || request.consumed_at || request.replaced_at) {
        throw new ServiceError('code_expired', 'Unknown or replaced code');
      }
      // The lockout is checked first, so every try during it (even the right code) says how long to wait.
      const locked = await lockoutLeftS(ctx, request.phone_hash);
      if (locked > 0) throw new ServiceError('too_many_attempts', 'Number locked', { retryAfterS: locked });
      if (request.attempts >= MAX_CODE_ATTEMPTS || ctx.now() > Date.parse(request.expires_at)) {
        throw new ServiceError('code_expired', 'Code expired');
      }

      if (!timingSafeEqual(await codeHash(ctx, requestId, digits), request.code_hash)) {
        const attempts = request.attempts + 1;
        await ctx.tx`update app.otp_requests set attempts = ${attempts} where id = ${requestId}`;
        // Wrong guesses also count per number, whichever code they were for: asking for a new code starts the
        // per-request count at 0 again, which would give an attacker endless guesses.
        const wrongKey = `otp:wrong:${request.phone_hash}`;
        await rateHit(ctx, wrongKey, RATE_LIMITS.codeWrongGuesses);
        const numberFull = !(await rateCheck(ctx, wrongKey, RATE_LIMITS.codeWrongGuesses)).ok;
        if (attempts >= MAX_CODE_ATTEMPTS || numberFull) {
          await ctx.tx`
            insert into app.otp_lockouts (phone_hash, locked_until)
            values (${request.phone_hash}, ${ctx.nowIso(LOCKOUT_S * 1000)}::timestamptz)
            on conflict (phone_hash) do update set locked_until = excluded.locked_until`;
          throw keepWrites(new ServiceError('too_many_attempts', 'Too many wrong codes', { retryAfterS: LOCKOUT_S }));
        }
        throw keepWrites(
          new ServiceError('code_invalid', 'Wrong code', { details: { attemptsLeft: MAX_CODE_ATTEMPTS - attempts } }),
        );
      }

      await ctx.tx`update app.otp_requests set consumed_at = ${ctx.nowIso()}::timestamptz where id = ${requestId}`;
      const phone = request.phone_e164;
      let [user] = await ctx.tx<{ id: string; display_name: string; suspended_at: string | null }[]>`
        select id, display_name, suspended_at from app.users where phone_e164 = ${phone} for update`;
      if (user?.suspended_at) throw new ServiceError('forbidden', 'Account suspended');
      if (!user) {
        await requireEnabled(ctx, 'signups_enabled', 'Sign-ups are paused');
        const id = newUuid();
        const now = ctx.nowIso();
        [user] = await ctx.tx<{ id: string; display_name: string; suspended_at: null }[]>`
          insert into app.users (id, phone_e164, avatar_color, languages, member_since, created_at, updated_at)
          values (${id}, ${phone}, ${avatarColors[randomIndex(avatarColors.length)]}, ${[ctx.lang]}::text[],
                  ${now}::timestamptz, ${now}::timestamptz, ${now}::timestamptz)
          returning id, display_name, suspended_at`;
      }
      const session = await startSession(ctx, user.id);
      return { session, isNewUser: user.display_name.trim().length === 0 };
    },
  },

  signOut: {
    auth: 'public',
    async run(ctx) {
      if (!ctx.sessionId) return;
      await ctx.tx`update app.sessions set revoked_at = ${ctx.nowIso()}::timestamptz where id = ${ctx.sessionId}`;
    },
  },

  deleteAccount: {
    auth: 'user',
    run: (ctx) => deleteAccount(ctx),
  },
};
