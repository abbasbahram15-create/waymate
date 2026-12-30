/**
 * Chat threads and messages for one viewer. Mirrors src/services/mock/views.ts:
 * - message status per viewer: my message is `read` once another participant read up to it, else `sent`;
 *   someone else's is `read` once I read up to it, else `delivered`; system messages are `delivered`;
 * - system messages carry an i18n key and params; params that name a person (`system_user_params`, user
 *   ids) become that person's first name in the reader's language ("Deleted user" whole);
 * - threads: participants' public profiles, last message, unread count for the viewer, and `blockedByMe`
 *   for direct chats. No `title`: the app names threads itself (src/features/chat/names.ts), as with the mock.
 */
import type { ChatMessage, ChatThread, ID, MessageStatus, PriceOffer } from '@/services/types';

import type { RequestContext } from '../core/context';
import { blockedBy } from './blocks';
import { publicProfile, shortNameOf } from './people';
import {
  asCurrency,
  asOfferStatus,
  asPer,
  loadLastMessages,
  loadMessages,
  loadParticipants,
  loadThreads,
  loadUnreadCounts,
  loadUsers,
  type LocationJson,
  type MessageRow,
  type ParticipantRow,
  type PriceOfferJson,
  type ThreadRow,
  type UserRow,
} from './rows';
import { definedOnly, msOf, point } from './shared';

export function messageStatus(m: MessageRow, viewerId: ID | null, participants: readonly ParticipantRow[]): MessageStatus {
  if (!m.sender_id) return 'delivered';
  const created = msOf(m.created_at);
  if (m.sender_id === viewerId) {
    const readByOther = participants.some((p) => p.user_id !== viewerId && msOf(p.last_read_at) >= created);
    return readByOther ? 'read' : 'sent';
  }
  const mine = viewerId ? participants.find((p) => p.user_id === viewerId) : undefined;
  return mine && msOf(mine.last_read_at) >= created ? 'read' : 'delivered';
}

export function priceOfferView(json: PriceOfferJson | null): PriceOffer | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const amount = Number(json.amount);
  const currency = asCurrency(json.currency);
  const per = asPer(json.per);
  const status = asOfferStatus(json.status);
  if (!Number.isFinite(amount) || !currency || !per || !status) return undefined;
  return definedOnly({
    amount,
    currency,
    per,
    status,
    bookingId: typeof json.bookingId === 'string' ? json.bookingId : undefined,
    respondedAt: typeof json.respondedAt === 'string' ? json.respondedAt : undefined,
  });
}

function locationView(json: LocationJson | null): ChatMessage['location'] {
  const p = json?.location;
  if (!json || !p) return undefined;
  const latitude = Number(p.latitude);
  const longitude = Number(p.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  return definedOnly({ label: typeof json.label === 'string' ? json.label : undefined, location: point(latitude, longitude) });
}

/** User ids named by system messages (to load them in the same batch). */
export function systemUserIds(messages: Iterable<MessageRow>): ID[] {
  const ids: ID[] = [];
  for (const m of messages) {
    for (const value of Object.values(m.system_user_params ?? {})) if (typeof value === 'string') ids.push(value);
  }
  return ids;
}

export function messageView(
  ctx: RequestContext,
  m: MessageRow,
  viewerId: ID | null,
  participants: readonly ParticipantRow[],
  users: ReadonlyMap<ID, UserRow>,
): ChatMessage {
  let systemParams: Record<string, string | number> | undefined;
  if (m.system_params && typeof m.system_params === 'object') {
    systemParams = {};
    for (const [key, value] of Object.entries(m.system_params)) {
      if (typeof value === 'string' || typeof value === 'number') systemParams[key] = value;
    }
  }
  if (m.system_user_params && typeof m.system_user_params === 'object') {
    systemParams = systemParams ?? {};
    for (const [key, userId] of Object.entries(m.system_user_params)) {
      const user = typeof userId === 'string' ? users.get(userId) : undefined;
      systemParams[key] = user ? shortNameOf(ctx, user) : '';
    }
  }
  return definedOnly({
    id: m.id,
    threadId: m.thread_id,
    senderId: m.sender_id ?? 'system',
    kind: m.kind,
    text: m.text ?? undefined,
    priceOffer: priceOfferView(m.price_offer),
    location: locationView(m.location),
    systemKey: m.system_key ?? undefined,
    systemParams,
    createdAt: m.created_at,
    status: messageStatus(m, viewerId, participants),
    clientId: m.client_id ?? undefined,
  });
}

/** Message views from rows already loaded, in their order (two queries: participants, named users). */
export async function messageViewsFromRows(ctx: RequestContext, viewerId: ID | null, rows: readonly MessageRow[]): Promise<ChatMessage[]> {
  const [participants, users] = await Promise.all([
    loadParticipants(
      ctx,
      rows.map((m) => m.thread_id),
    ),
    loadUsers(ctx, systemUserIds(rows)),
  ]);
  return rows.map((m) => messageView(ctx, m, viewerId, participants.get(m.thread_id) ?? [], users));
}

/** Message views by id for `viewerId`. The caller checks that the viewer is in the thread. */
export async function buildMessages(ctx: RequestContext, viewerId: ID | null, ids: Iterable<ID | null | undefined>): Promise<Map<ID, ChatMessage>> {
  const rows = await loadMessages(ctx, ids);
  const views = await messageViewsFromRows(ctx, viewerId, [...rows.values()]);
  return new Map(views.map((v) => [v.id, v]));
}

export function threadView(
  ctx: RequestContext,
  t: ThreadRow,
  viewerId: ID | null,
  data: {
    participants: readonly ParticipantRow[];
    users: ReadonlyMap<ID, UserRow>;
    lastMessage?: MessageRow;
    unreadCount: number;
    /** People the viewer blocked (only the other person of a direct chat matters). */
    blockedByViewer: ReadonlySet<ID>;
  },
): ChatThread {
  const other = t.kind === 'direct' ? data.participants.find((p) => p.user_id !== viewerId)?.user_id : undefined;
  const participants = data.participants
    .map((p) => data.users.get(p.user_id))
    .filter((u): u is UserRow => Boolean(u))
    .map((u) => publicProfile(ctx, u));
  return definedOnly({
    id: t.id,
    kind: t.kind,
    participants,
    tripId: t.trip_id ?? undefined,
    bookingId: t.booking_id ?? undefined,
    lastMessage: data.lastMessage ? messageView(ctx, data.lastMessage, viewerId, data.participants, data.users) : undefined,
    unreadCount: viewerId ? data.unreadCount : 0,
    updatedAt: t.updated_at,
    blockedByMe: other && viewerId ? data.blockedByViewer.has(other) : undefined,
  });
}

/** Thread views by id for `viewerId` (six queries for any number). The caller checks membership. */
export async function buildThreads(ctx: RequestContext, viewerId: ID | null, ids: Iterable<ID | null | undefined>): Promise<Map<ID, ChatThread>> {
  const list = [...ids];
  const [threads, participants, last, unread] = await Promise.all([
    loadThreads(ctx, list),
    loadParticipants(ctx, list),
    loadLastMessages(ctx, list),
    loadUnreadCounts(ctx, viewerId, list),
  ]);
  const people = [...participants.values()].flat().map((p) => p.user_id);
  const [users, blocked] = await Promise.all([
    loadUsers(ctx, [...people, ...systemUserIds(last.values())]),
    blockedBy(ctx, viewerId, people),
  ]);
  const out = new Map<ID, ChatThread>();
  for (const [id, t] of threads) {
    out.set(
      id,
      threadView(ctx, t, viewerId, {
        participants: participants.get(id) ?? [],
        users,
        lastMessage: last.get(id),
        unreadCount: unread.get(id) ?? 0,
        blockedByViewer: blocked,
      }),
    );
  }
  return out;
}
