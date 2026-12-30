/**
 * Cache patch helpers shared by the optimistic mutations and realtime-sync.
 * They never mutate cached data in place (TanStack compares by reference).
 */
import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';

import { distanceM } from '@/utils/geo';

import { isReportActive, shouldRemove } from '../rules/reports';
import type {
  Booking,
  BookingWithContext,
  ChatMessage,
  ChatThread,
  DriverSummary,
  HazardReport,
  ID,
  ISODateTime,
  LatLng,
  MessageStatus,
  Trip,
} from '../types';
import { areaOfKey, qk } from './query-keys';

/** Snapshot of the queries under a prefix, for rollback. */
export type Snapshot = [QueryKey, unknown][];

/** Tells whether a query's data holds the item an optimistic update changes. */
export type Holds = (data: unknown) => boolean;

/** The queries under `prefix` (with `holds`: only those holding the item), for rollback. */
export function snapshot(client: QueryClient, prefix: QueryKey, holds?: Holds): Snapshot {
  return client.getQueriesData({
    queryKey: prefix,
    predicate: holds && ((query) => query.state.data !== undefined && holds(query.state.data)),
  });
}

export function restore(client: QueryClient, saved: Snapshot | undefined): void {
  for (const [key, data] of saved ?? []) client.setQueryData(key, data);
}

/**
 * Before an optimistic update: cancels the outgoing refetches of the loaded queries under `prefix`
 * (with `holds`: only those holding the item), so that an older answer cannot overwrite the update.
 * A first load is never cancelled: TanStack would put the query back to "pending" with nothing
 * fetching, and the screen would wait forever.
 */
export function cancelRefetches(client: QueryClient, prefix: QueryKey, holds?: Holds): Promise<void> {
  return client.cancelQueries({
    queryKey: prefix,
    predicate: (query) => query.state.data !== undefined && (!holds || holds(query.state.data)),
  });
}

/**
 * Runs a cache patch for one query now, or, while its first load is in flight, once that load is in:
 * before, there is nothing to patch, and the loaded data may predate the change.
 */
export function patchWhenLoaded(client: QueryClient, queryKey: QueryKey, patch: () => void): void {
  const query = client.getQueryCache().find({ queryKey, exact: true });
  const firstLoad = query && query.state.data === undefined ? query.promise : undefined;
  // The query stores the loaded data before this runs (its own handler was registered first).
  if (firstLoad) void firstLoad.then(patch, () => undefined);
  else patch();
}

/** Replaces `item` (matched by id) in a list, keeping order; null when the list does not have it. */
export function replaceById<T extends { id: ID }>(list: readonly T[], item: T): T[] | null {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return null;
  const next = list.slice();
  next[i] = item;
  return next;
}

const time = (iso: ISODateTime) => Date.parse(iso);

// --- area lists ("near" queries) -------------------------------------------------------------------

/**
 * Replaces every cached `[scope, 'near', lat, lng, radiusM]` list with the items that lie in its area.
 * Used for realtime events that carry the whole current set (traffic, presence).
 */
export function replaceAreaLists<T>(
  client: QueryClient,
  scope: string,
  items: readonly T[],
  inArea: (item: T, center: LatLng, radiusM: number) => boolean,
): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [scope, 'near'] })) {
    const area = areaOfKey(query.queryKey);
    if (!area || query.state.data === undefined) continue;
    client.setQueryData(
      query.queryKey,
      items.filter((item) => inArea(item, area.center, area.radiusM)),
    );
  }
}

// --- reports ---------------------------------------------------------------------------------------

/**
 * Puts a report into every cached "reports near" list: replaces it where present, adds it where it lies
 * inside the list's area, and drops it everywhere once it is expired or voted away.
 */
export function upsertReport(client: QueryClient, report: HazardReport, now: number = Date.now()): void {
  const gone = !isReportActive(report, now) || shouldRemove(report);
  for (const query of client.getQueryCache().findAll({ queryKey: [...qk.reports(), 'near'] })) {
    const list = query.state.data as HazardReport[] | undefined;
    if (!list) continue;
    const present = list.some((r) => r.id === report.id);
    let next: HazardReport[] | null = null;
    if (gone) {
      if (present) next = list.filter((r) => r.id !== report.id);
    } else if (present) {
      next = replaceById(list, report);
    } else {
      const area = areaOfKey(query.queryKey);
      if (area && distanceM(area.center, report.location) <= area.radiusM) next = [...list, report];
    }
    if (next) client.setQueryData(query.queryKey, next);
  }
}

/** For `snapshot` / `cancelRefetches`: the "reports near" lists that hold a report. */
export function holdsReport(reportId: ID): Holds {
  return (data) => (data as HazardReport[]).some((r) => r.id === reportId);
}

export function removeReport(client: QueryClient, reportId: ID): void {
  client.setQueriesData<HazardReport[]>({ queryKey: [...qk.reports(), 'near'] }, (list) =>
    list && list.some((r) => r.id === reportId) ? list.filter((r) => r.id !== reportId) : list,
  );
}

/** Applies `update` to one report wherever it is cached. */
export function updateReport(client: QueryClient, reportId: ID, update: (r: HazardReport) => HazardReport): void {
  client.setQueriesData<HazardReport[]>({ queryKey: [...qk.reports(), 'near'] }, (list) =>
    list && list.some((r) => r.id === reportId) ? list.map((r) => (r.id === reportId ? update(r) : r)) : list,
  );
}

// --- bookings & trips ------------------------------------------------------------------------------

/**
 * Applies `update` to one booking wherever a BookingWithContext list or item is cached.
 * Returns false when no cached query had the booking.
 */
export function updateBooking(
  client: QueryClient,
  bookingId: ID,
  update: (b: BookingWithContext) => BookingWithContext,
): boolean {
  let found = false;
  const patchList = (list: BookingWithContext[] | undefined) => {
    if (!list || !list.some((b) => b.booking.id === bookingId)) return list;
    found = true;
    return list.map((b) => (b.booking.id === bookingId ? update(b) : b));
  };
  client.setQueriesData<BookingWithContext[]>({ queryKey: qk.tripBookingsAll() }, patchList);
  client.setQueriesData<BookingWithContext[]>({ queryKey: qk.myBookings() }, patchList);
  client.setQueryData<BookingWithContext>(qk.booking(bookingId), (item) => {
    if (!item) return item;
    found = true;
    return update(item);
  });
  return found;
}

/** For `snapshot` / `cancelRefetches`: the booking lists that hold a booking. */
export function holdsBooking(bookingId: ID): Holds {
  return (data) => (data as BookingWithContext[]).some((b) => b.booking.id === bookingId);
}

/** Puts the server's latest version of a booking everywhere it is cached. */
export function applyBooking(client: QueryClient, booking: Booking): boolean {
  return updateBooking(client, booking.id, (b) => ({ ...b, booking }));
}

/** The cached copy of a booking (its detail, else any list that has it). */
export function cachedBooking(client: QueryClient, bookingId: ID): BookingWithContext | undefined {
  const item = client.getQueryData<BookingWithContext>(qk.booking(bookingId));
  if (item) return item;
  const lists = [
    ...client.getQueriesData<BookingWithContext[]>({ queryKey: qk.myBookings() }),
    ...client.getQueriesData<BookingWithContext[]>({ queryKey: qk.tripBookingsAll() }),
  ];
  for (const [, list] of lists) {
    const found = list?.find((b) => b.booking.id === bookingId);
    if (found) return found;
  }
  return undefined;
}

const patchTripList = (trip: Trip) => (list: Trip[] | undefined) =>
  (list && replaceById(list, trip)) ?? list;

/**
 * Puts the latest version of a trip into the trip detail, the trip lists and every booking that
 * carries it. Returns false when no list or item had the trip (callers refetch lists that may need it).
 */
export function applyTrip(client: QueryClient, trip: Trip): boolean {
  let found = false;
  client.setQueryData<Trip>(qk.trip(trip.id), (old) => {
    if (!old) return old;
    found = true;
    return trip;
  });
  const lists: QueryKey[] = [qk.myTrips(), qk.driverTrips(trip.driverId)];
  for (const key of lists) {
    const list = client.getQueryData<Trip[]>(key);
    if (list?.some((t) => t.id === trip.id)) {
      found = true;
      client.setQueryData<Trip[]>(key, patchTripList(trip));
    }
  }
  const patchContexts = (list: BookingWithContext[] | undefined) =>
    list && list.some((b) => b.trip.id === trip.id) ? list.map((b) => (b.trip.id === trip.id ? { ...b, trip } : b)) : list;
  client.setQueriesData<BookingWithContext[]>({ queryKey: qk.tripBookingsAll() }, patchContexts);
  client.setQueriesData<BookingWithContext[]>({ queryKey: qk.myBookings() }, patchContexts);
  client.setQueriesData<BookingWithContext>({ queryKey: [...qk.bookings(), 'one'] }, (b) =>
    b && b.trip.id === trip.id ? { ...b, trip } : b,
  );
  client.setQueriesData<DriverSummary[]>({ queryKey: [...qk.drivers(), 'near'] }, (list) => {
    if (!list || !list.some((s) => s.nextTrips.some((t) => t.id === trip.id))) return list;
    const open = trip.status === 'scheduled' && trip.seatsBooked < trip.seatsTotal;
    return list.map((s) =>
      s.nextTrips.some((t) => t.id === trip.id)
        ? {
            ...s,
            nextTrips: open ? s.nextTrips.map((t) => (t.id === trip.id ? trip : t)) : s.nextTrips.filter((t) => t.id !== trip.id),
          }
        : s,
    );
  });
  return found;
}

// --- chat ------------------------------------------------------------------------------------------

/** `useMessages` cache: pages[0] is the newest page; each page is oldest first. */
export type MessagePages = InfiniteData<ChatMessage[], ISODateTime | undefined>;

const sameMessage = (a: ChatMessage, b: ChatMessage) => a.id === b.id || (!!a.clientId && a.clientId === b.clientId);

const byCreatedAt = (a: ChatMessage, b: ChatMessage) => time(a.createdAt) - time(b.createdAt);

/**
 * Adds or replaces a message in its thread's cached pages. A server message replaces the optimistic one
 * with the same `clientId`. Threads that are not cached are left alone (they load fresh when opened).
 */
export function upsertMessage(client: QueryClient, message: ChatMessage): void {
  client.setQueryData<MessagePages>(qk.messages(message.threadId), (data) => {
    if (!data) return data;
    let found = false;
    const pages = data.pages.map((page) => {
      if (!page.some((m) => sameMessage(m, message))) return page;
      found = true;
      return page.map((m) => (sameMessage(m, message) ? message : m)).sort(byCreatedAt);
    });
    if (found) return { ...data, pages };
    const [newest = [], ...older] = data.pages;
    return { ...data, pages: [[...newest, message].sort(byCreatedAt), ...older] };
  });
}

/** Sets the status of a cached message (by `clientId`), e.g. `failed` after a send error. */
export function setMessageStatus(client: QueryClient, threadId: ID, clientId: string, status: MessageStatus): void {
  client.setQueryData<MessagePages>(qk.messages(threadId), (data) => {
    if (!data || !data.pages.some((page) => page.some((m) => m.clientId === clientId))) return data;
    return {
      ...data,
      pages: data.pages.map((page) =>
        page.some((m) => m.clientId === clientId) ? page.map((m) => (m.clientId === clientId ? { ...m, status } : m)) : page,
      ),
    };
  });
}

/** Whether the inbox lists a thread (the server hides unused chats and chats with blocked people). */
function listedInInbox(thread: ChatThread): boolean {
  return thread.lastMessage !== undefined && !(thread.kind === 'direct' && thread.blockedByMe);
}

/** Puts a thread into the inbox list (newest activity first) and the thread detail, when cached. */
export function upsertThread(client: QueryClient, thread: ChatThread): void {
  client.setQueryData<ChatThread>(qk.thread(thread.id), (old) => (old ? thread : old));
  client.setQueryData<ChatThread[]>(qk.threads(), (list) => {
    if (!list) return list;
    const rest = list.filter((t) => t.id !== thread.id);
    if (!listedInInbox(thread)) return rest.length === list.length ? list : rest;
    return [...rest, thread].sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
  });
}

/** Applies `update` to a thread in the inbox list and the thread detail. */
export function updateThread(client: QueryClient, threadId: ID, update: (t: ChatThread) => ChatThread): void {
  client.setQueryData<ChatThread>(qk.thread(threadId), (old) => (old ? update(old) : old));
  client.setQueryData<ChatThread[]>(qk.threads(), (list) =>
    list && list.some((t) => t.id === threadId) ? list.map((t) => (t.id === threadId ? update(t) : t)) : list,
  );
}
