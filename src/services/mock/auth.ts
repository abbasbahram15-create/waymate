/**
 * Demo sign-in with SMS-style one-time codes. The code is returned as `demoCode` (no SMS is sent).
 * Enforces the real rules: 1 code request / 60 s and 5 / hour per number, codes expire after 300 s,
 * 5 wrong codes lock the number for 15 minutes.
 */
import { avatarColors } from '@/theme/tokens';
import { newId, newToken, randomDigits } from '@/utils/id';
import { parseInput, schemas } from '@/utils/validation';

import { type AuthService, ServiceError } from '../contracts';
import type { ID, OtpChannel } from '../types';
import type { MockContext } from './context';
import type { UserRecord } from './db';
import { SEED_IDS, DEMO_PHONE } from './seed-ids';

export const CODE_TTL_S = 300;
export const RESEND_S = 60;
export const MAX_CODE_ATTEMPTS = 5;
export const LOCKOUT_S = 15 * 60;

interface CodeRequest {
  phone: string;
  code: string;
  channel: OtpChannel;
  createdAt: number;
  attempts: number;
  /** A channel switch was already used for this number. */
  switched?: boolean;
}

export interface AuthInternals {
  service: AuthService;
  /** Removes every trace of a user (account deletion). */
  deleteUserData(userId: ID): void;
}

export function createAuthService(ctx: MockContext, hooks: { resetWorld(): Promise<void> }): AuthInternals {
  const requests = new Map<string, CodeRequest>();
  const lockedUntil = new Map<string, number>();

  function lockout(phone: string): number {
    const until = lockedUntil.get(phone) ?? 0;
    const left = Math.ceil((until - ctx.now()) / 1000);
    if (left <= 0) lockedUntil.delete(phone);
    return Math.max(0, left);
  }

  function findUserByPhone(phone: string): UserRecord | undefined {
    return Object.values(ctx.db.users).find((u) => u.phone === phone);
  }

  /** First real sign-up takes over the seeded demo user, so their bookings and chats are there. */
  function signUp(phone: string): { user: UserRecord; isNewUser: boolean } {
    const me = ctx.db.users[SEED_IDS.me];
    if (me && me.phone === DEMO_PHONE) {
      me.phone = phone;
      me.displayName = '';
      delete me.altNames;
      return { user: me, isNewUser: true };
    }
    const user: UserRecord = {
      id: newId('usr'),
      persona: 'account',
      phone,
      displayName: '',
      avatarColor: ctx.rng.pick(avatarColors),
      languages: [ctx.lang()],
      memberSince: ctx.nowIso(),
      reputation: 0,
      ratingSum: 0,
      ratingCount: 0,
      blocked: [],
    };
    ctx.db.users[user.id] = user;
    return { user, isNewUser: true };
  }

  function deleteUserData(userId: ID): void {
    const db = ctx.db;
    const tripIds = new Set(Object.values(db.trips).filter((t) => t.driverId === userId).map((t) => t.id));
    for (const b of Object.values(db.bookings)) {
      if (b.riderId === userId || b.driverId === userId || tripIds.has(b.tripId)) delete db.bookings[b.id];
    }
    for (const id of tripIds) delete db.trips[id];
    for (const t of Object.values(db.threads)) {
      if (!t.participantIds.includes(userId)) continue;
      if (t.kind === 'direct' || (t.tripId && tripIds.has(t.tripId))) {
        delete db.threads[t.id];
        for (const m of Object.values(db.messages)) if (m.threadId === t.id) delete db.messages[m.id];
      } else {
        t.participantIds = t.participantIds.filter((id) => id !== userId);
        delete t.lastReadAt[userId];
      }
    }
    for (const m of Object.values(db.messages)) if (m.senderId === userId) delete db.messages[m.id];
    for (const r of Object.values(db.reports)) if (r.reporterId === userId) delete db.reports[r.id];
    for (const r of Object.values(db.reviews)) if (r.authorId === userId || r.subjectId === userId) delete db.reviews[r.id];
    for (const [key, s] of Object.entries(db.sessions)) if (s.userId === userId) delete db.sessions[key];
    for (const u of Object.values(db.users)) u.blocked = u.blocked.filter((id) => id !== userId);
    db.userReports = db.userReports.filter((r) => r.reporterId !== userId && r.userId !== userId);
    delete db.drivers[userId];
    delete db.users[userId];
    ctx.persist();
  }

  const service: AuthService = {
    getSession: () =>
      ctx.call(
        'auth.getSession',
        async () => {
          const token = await ctx.tokenStore.get();
          const userId = token ? ctx.sessionUser(token) : null;
          ctx.userId = userId;
          if (!token || !userId) {
            if (token) await ctx.tokenStore.clear();
            return null;
          }
          const session = ctx.sessionRecord(token);
          return { userId, token, expiresAt: session?.expiresAt ?? ctx.nowIso() };
        },
        { latency: false },
      ),

    requestCode: (phoneE164, opts) =>
      ctx.call('auth.requestCode', () => {
        const phone = parseInput(schemas.phone, phoneE164);
        const channel: OtpChannel = parseInput(schemas.otpChannel, opts?.channel ?? 'whatsapp');
        const locked = lockout(phone);
        if (locked > 0) throw new ServiceError('too_many_attempts', 'Number locked', { retryAfterS: locked });
        const now = ctx.now();
        const previous = [...requests.values()].filter((r) => r.phone === phone).pop();
        // "Send by SMS instead" right after a WhatsApp code is allowed once; it still counts per hour.
        const channelSwitch = previous !== undefined && previous.channel !== channel && !previous.switched;
        const resend = channelSwitch ? { ok: true as const } : ctx.limits.codeResend.check(phone, now);
        if (!resend.ok) throw new ServiceError('rate_limited', 'Wait before asking again', { retryAfterS: resend.retryAfterS });
        const hourly = ctx.limits.codeHourly.hit(phone, now);
        if (!hourly.ok) throw new ServiceError('rate_limited', 'Too many code requests', { retryAfterS: hourly.retryAfterS });
        if (!channelSwitch) ctx.limits.codeResend.hit(phone, now);
        // Only the newest code of a number is valid.
        for (const [id, r] of requests) if (r.phone === phone) requests.delete(id);
        const requestId = newId('otp');
        const code = randomDigits(6);
        requests.set(requestId, { phone, code, channel, createdAt: now, attempts: 0, switched: channelSwitch || previous?.switched });
        return { requestId, expiresInS: CODE_TTL_S, resendInS: RESEND_S, channel, demoCode: code };
      }),

    verifyCode: (requestId, code) =>
      ctx.call('auth.verifyCode', async () => {
        const id = parseInput(schemas.id, requestId);
        const digits = parseInput(schemas.otpCode, code);
        const request = requests.get(id);
        if (!request) throw new ServiceError('code_expired', 'Unknown or replaced code');
        // The lockout is checked first, so every try during it (even the right code) says how long to wait.
        const locked = lockout(request.phone);
        if (locked > 0) throw new ServiceError('too_many_attempts', 'Number locked', { retryAfterS: locked });
        if (request.attempts >= MAX_CODE_ATTEMPTS || ctx.now() - request.createdAt > CODE_TTL_S * 1000) {
          requests.delete(id);
          throw new ServiceError('code_expired', 'Code expired');
        }
        if (digits !== request.code) {
          request.attempts += 1;
          if (request.attempts >= MAX_CODE_ATTEMPTS) {
            // Kept (used up) so later tries during the lockout get `too_many_attempts`, not "expired".
            lockedUntil.set(request.phone, ctx.now() + LOCKOUT_S * 1000);
            throw new ServiceError('too_many_attempts', 'Too many wrong codes', { retryAfterS: LOCKOUT_S });
          }
          throw new ServiceError('code_invalid', 'Wrong code', {
            details: { attemptsLeft: MAX_CODE_ATTEMPTS - request.attempts },
          });
        }
        requests.delete(id);
        let user = findUserByPhone(request.phone);
        let isNewUser = false;
        if (!user) ({ user, isNewUser } = signUp(request.phone));
        else isNewUser = user.displayName.trim().length === 0;
        const session = await ctx.startSession(user.id, newToken());
        ctx.touch();
        return { session, isNewUser };
      }),

    signOut: () =>
      ctx.call('auth.signOut', async () => {
        await ctx.endSession();
      }),

    deleteAccount: () =>
      ctx.call('auth.deleteAccount', async () => {
        const user = ctx.requireUser();
        await ctx.endSession();
        if (user.id === SEED_IDS.me) {
          // The demo world is built around this user: start a fresh demo.
          await hooks.resetWorld();
        } else {
          deleteUserData(user.id);
        }
      }),
  };

  return { service, deleteUserData };
}
