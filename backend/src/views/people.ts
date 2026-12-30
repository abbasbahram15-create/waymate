/**
 * People as other users see them (`PublicProfile`), as riders of a trip they are not on see them (first
 * names), and as they see themselves (`Me`). Mirrors src/services/mock/views.ts.
 *
 * A deleted account keeps its rows (chats and bookings of the other side) but shows as "Deleted user" in the
 * viewer's language, with no avatar, rating or driver badge.
 */
import type { ID, LanguageCode, Me, Place, PublicProfile } from '@/services/types';
import { firstName } from '@/utils/privacy';

import { avatarPublicUrl } from '../core/avatars';
import type { RequestContext } from '../core/context';
import { serverText } from '../core/texts';
import { loadMeRow, loadUsers, type MeRow, type SeatRow, type UserRow } from './rows';
import { definedOnly, point } from './shared';

const LANGUAGES: readonly LanguageCode[] = ['en', 'ar', 'ckb'];

function isLanguage(value: string): value is LanguageCode {
  return (LANGUAGES as readonly string[]).includes(value);
}

/** Alternative spellings, only known languages with a non-empty name. */
function altNamesOf(user: Pick<UserRow, 'alt_names'>): Partial<Record<LanguageCode, string>> | undefined {
  const out: Partial<Record<LanguageCode, string>> = {};
  for (const lang of LANGUAGES) {
    const name = user.alt_names?.[lang];
    if (typeof name === 'string' && name.trim()) out[lang] = name;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The name `lang` readers see: the spelling for their language if the person gave one, else the typed name;
 * "Deleted user" (translated) for a deleted account.
 */
export function nameOf(
  ctx: RequestContext,
  user: Pick<UserRow, 'display_name' | 'alt_names' | 'deleted_at'>,
  lang: LanguageCode = ctx.lang,
): string {
  if (user.deleted_at) return serverText('deletedUser', lang);
  const alt = user.alt_names?.[lang];
  return typeof alt === 'string' && alt.trim() ? alt : user.display_name;
}

/** How a person is named inside a sentence (system messages): first name, or "Deleted user" whole. */
export function shortNameOf(
  ctx: RequestContext,
  user: Pick<UserRow, 'display_name' | 'alt_names' | 'deleted_at'>,
  lang: LanguageCode = ctx.lang,
): string {
  return user.deleted_at ? serverText('deletedUser', lang) : firstName(nameOf(ctx, user, lang));
}

function deletedProfile(ctx: RequestContext, user: UserRow): PublicProfile {
  return {
    id: user.id,
    displayName: serverText('deletedUser', ctx.lang),
    avatarColor: user.avatar_color,
    rating: null,
    ratingCount: 0,
    isDriver: false,
    driverVerified: false,
    memberSince: user.member_since,
    languages: [],
    reputation: 0,
  };
}

/** What any other user may see about a person. */
export function publicProfile(ctx: RequestContext, user: UserRow): PublicProfile {
  if (user.deleted_at) return deletedProfile(ctx, user);
  return definedOnly({
    id: user.id,
    displayName: user.display_name,
    altNames: altNamesOf(user),
    avatarColor: user.avatar_color,
    avatarUrl: avatarPublicUrl(ctx.config, user.avatar_url),
    rating: user.rating_count > 0 ? Math.round((user.rating_sum / user.rating_count) * 10) / 10 : null,
    ratingCount: user.rating_count,
    isDriver: user.driver_verification !== null,
    driverVerified: user.driver_verification === 'verified',
    memberSince: user.member_since,
    languages: user.languages.filter(isLanguage),
    reputation: user.reputation,
  });
}

/** Prefix of the opaque id of a rider shown to people who are not on the trip (`rider:<bookingId>`). */
export const RIDER_HANDLE_PREFIX = 'rider:';

/**
 * What people who are not on a trip see about its riders: the first name (in the reader's language) and the
 * avatar colour, nothing else. The id is the opaque handle `rider:<bookingId>`, never the user id: a real id
 * would let a stranger open the rider's full profile or start a chat with them. Handles resolve nowhere
 * (`resolveUserRef` refuses them), so the apps use them only as list keys. The member-since date is the
 * booking's own, because the real one would be a fingerprint of the person.
 */
export function firstNameProfile(ctx: RequestContext, user: UserRow, seat: Pick<SeatRow, 'id' | 'created_at'>): PublicProfile {
  const id = `${RIDER_HANDLE_PREFIX}${seat.id}`;
  if (user.deleted_at) return { ...deletedProfile(ctx, user), id, memberSince: seat.created_at };
  return {
    id,
    displayName: firstName(nameOf(ctx, user)),
    avatarColor: user.avatar_color,
    rating: null,
    ratingCount: 0,
    isDriver: false,
    driverVerified: false,
    memberSince: seat.created_at,
    languages: [],
    reputation: 0,
  };
}

function placeView(place: Place | null): Place | undefined {
  if (!place || typeof place !== 'object' || !place.location) return undefined;
  const nameLocalized: Partial<Record<LanguageCode, string>> = {};
  for (const lang of LANGUAGES) {
    const name = place.nameLocalized?.[lang];
    if (typeof name === 'string' && name) nameLocalized[lang] = name;
  }
  return definedOnly({
    id: String(place.id ?? ''),
    name: String(place.name ?? ''),
    nameLocalized: Object.keys(nameLocalized).length ? nameLocalized : undefined,
    address: typeof place.address === 'string' ? place.address : undefined,
    location: point(Number(place.location.latitude), Number(place.location.longitude)),
    kind: place.kind ?? undefined,
    category: typeof place.category === 'string' ? place.category : undefined,
    city: typeof place.city === 'string' ? place.city : undefined,
  });
}

/** The signed-in user's own view, with the private fields (phone, places). Owner only. */
export function meView(ctx: RequestContext, me: MeRow): Me {
  return definedOnly({
    ...publicProfile(ctx, me),
    phone: me.phone_e164 ?? '',
    homePlace: placeView(me.home_place),
    workPlace: placeView(me.work_place),
    hasDriverProfile: me.driver_verification !== null,
  });
}

// --- builders ---------------------------------------------------------------------------------

/** Public profiles by id (missing users are left out). */
export async function buildProfiles(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, PublicProfile>> {
  const users = await loadUsers(ctx, ids);
  return new Map([...users].map(([id, user]) => [id, publicProfile(ctx, user)]));
}

/** `Me` for `userId`, or null when the account does not exist or was deleted. */
export async function buildMe(ctx: RequestContext, userId: ID): Promise<Me | null> {
  const row = await loadMeRow(ctx, userId);
  return row && !row.deleted_at ? meView(ctx, row) : null;
}
