/** Profile, blocking and user reports for the demo backend. */
import { newId } from '@/utils/id';
import { parseInput, schemas } from '@/utils/validation';

import { type ProfileService, ServiceError } from '../contracts';
import type { Place } from '../types';
import type { MockContext } from './context';
import { emitMe } from './ops';
import { meView, publicProfile, resolveUserRef } from './views';

function toPlace(input: Place, kind: 'home' | 'work'): Place {
  return JSON.parse(JSON.stringify({ ...input, kind })) as Place;
}

export function createProfileService(ctx: MockContext): ProfileService {
  return {
    getMe: () => ctx.call('profile.getMe', () => meView(ctx, ctx.requireUser())),

    updateMe: (patch) =>
      ctx.call('profile.updateMe', () => {
        const user = ctx.requireUser();
        const input = parseInput(schemas.updateMe, patch);
        if (input.displayName !== undefined) {
          // Other-script spellings belonged to the old name.
          if (input.displayName !== user.displayName && input.altNames === undefined) delete user.altNames;
          user.displayName = input.displayName;
        }
        if (input.altNames !== undefined) user.altNames = { ...input.altNames };
        if (input.avatarUrl !== undefined) {
          if (input.avatarUrl === null) delete user.avatarUrl;
          else user.avatarUrl = input.avatarUrl;
        }
        if (input.languages !== undefined) user.languages = input.languages;
        if (input.homePlace !== undefined) {
          if (input.homePlace === null) delete user.homePlace;
          else user.homePlace = toPlace(input.homePlace, 'home');
        }
        if (input.workPlace !== undefined) {
          if (input.workPlace === null) delete user.workPlace;
          else user.workPlace = toPlace(input.workPlace, 'work');
        }
        ctx.touch();
        emitMe(ctx, user.id);
        return meView(ctx, user);
      }),

    getPublicProfile: (userId) =>
      ctx.call('profile.getPublicProfile', () => {
        const id = parseInput(schemas.id, userId);
        const user = ctx.user(id);
        if (!user) throw new ServiceError('not_found', 'No such user');
        return publicProfile(ctx, user);
      }),

    block: (userId) =>
      ctx.call('profile.block', () => {
        const me = ctx.requireUser();
        const id = resolveUserRef(ctx, parseInput(schemas.id, userId));
        if (id === me.id) throw new ServiceError('invalid_input', 'Cannot block yourself', { details: { field: 'userId' } });
        if (!ctx.user(id)) throw new ServiceError('not_found', 'No such user');
        if (!me.blocked.includes(id)) me.blocked.push(id);
        ctx.touch();
      }),

    unblock: (userId) =>
      ctx.call('profile.unblock', () => {
        const me = ctx.requireUser();
        const id = parseInput(schemas.id, userId);
        me.blocked = me.blocked.filter((b) => b !== id);
        ctx.touch();
      }),

    listBlocked: () =>
      ctx.call('profile.listBlocked', () => {
        const me = ctx.requireUser();
        return me.blocked
          .map((id) => ctx.user(id))
          .filter((u) => u !== undefined)
          .map((u) => publicProfile(ctx, u));
      }),

    reportUser: (userId, reason, details) =>
      ctx.call('profile.reportUser', () => {
        const me = ctx.requireUser();
        const parsed = parseInput(schemas.reportUser, { userId, reason, details });
        const input = { ...parsed, userId: resolveUserRef(ctx, parsed.userId) };
        if (input.userId === me.id) throw new ServiceError('invalid_input', 'Cannot report yourself', { details: { field: 'userId' } });
        if (!ctx.user(input.userId)) throw new ServiceError('not_found', 'No such user');
        const limit = ctx.limits.userReports.hit(me.id, ctx.now());
        if (!limit.ok) throw new ServiceError('rate_limited', 'Too many reports', { retryAfterS: limit.retryAfterS });
        ctx.db.userReports.push({
          id: newId('ur'),
          reporterId: me.id,
          userId: input.userId,
          reason: input.reason,
          details: input.details,
          createdAt: ctx.nowIso(),
        });
        ctx.touch();
      }),
  };
}
