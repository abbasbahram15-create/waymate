/**
 * Realtime events. A handler records WHAT changed (`EventRef`) for each user who should hear about it; the
 * rows go into `app.user_events` in the same transaction, so a request that fails sends nothing. When a user
 * polls (`realtime.poll`), each ref is turned into the contract's `ServiceEvent`, built for that viewer
 * (privacy rules, blocks) in their language, from the data as it is at that moment. A ref whose item the
 * viewer can no longer see is dropped.
 *
 * Area-wide data (reports, traffic, people nearby) is not fanned out to everyone: apps refresh those lists by
 * polling the area. The reporter and voters of a report still get its events.
 */
import type { ID } from '@/services/types';

export type EventRef =
  | { type: 'report.upserted'; reportId: ID }
  | { type: 'report.removed'; reportId: ID }
  | { type: 'message.upserted'; messageId: ID }
  | { type: 'thread.upserted'; threadId: ID }
  | { type: 'typing'; threadId: ID; userId: ID; isTyping: boolean }
  | { type: 'booking.upserted'; bookingId: ID }
  | { type: 'trip.upserted'; tripId: ID }
  | { type: 'live.updated'; tripId: ID }
  | { type: 'me.updated' };

export type EventType = EventRef['type'];

/** Keeps one event per recipient and subject within a request (the last one wins). */
export function eventKey(userId: ID, ref: EventRef): string {
  switch (ref.type) {
    case 'report.upserted':
    case 'report.removed':
      return `${userId}|report|${ref.reportId}`;
    case 'message.upserted':
      return `${userId}|message|${ref.messageId}`;
    case 'thread.upserted':
      return `${userId}|thread|${ref.threadId}`;
    case 'typing':
      return `${userId}|typing|${ref.threadId}|${ref.userId}`;
    case 'booking.upserted':
      return `${userId}|booking|${ref.bookingId}`;
    case 'trip.upserted':
      return `${userId}|trip|${ref.tripId}`;
    case 'live.updated':
      return `${userId}|live|${ref.tripId}`;
    case 'me.updated':
      return `${userId}|me`;
  }
}
