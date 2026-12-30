/**
 * Keeps the query cache in step with the server (mounted once by the app providers):
 * - applies realtime events (`services.realtime`) to the cached lists and items;
 * - refetches server texts after a language change (demo texts are resolved in the UI language);
 * - drops viewer-specific data when the signed-in user changes;
 * - keeps ride reminders (local notifications, native only) in step with my confirmed bookings.
 */
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect } from 'react';

import { i18n } from '@/i18n';
import { services } from '@/services';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { distanceM } from '@/utils/geo';
import { logger } from '@/utils/logger';

import {
  cancelAllRideReminders,
  cancelRideReminders,
  notificationsSupported,
  scheduleRideReminders,
} from '../notifications';
import type { Booking, BookingWithContext, ID, ServiceEvent, Trip } from '../types';
import {
  applyBooking,
  applyTrip,
  cachedBooking,
  patchWhenLoaded,
  removeReport,
  replaceAreaLists,
  upsertMessage,
  upsertReport,
  upsertThread,
} from './cache';
import { isBackendQuery, qk } from './query-keys';
import { useTypingStore } from './typing';

export interface EventSyncOptions {
  /** The signed-in user (null when signed out). */
  myId: () => ID | null;
  /** Whether ride reminders are on in the settings. */
  remindersOn: () => boolean;
  /** Refetches that follow events are batched for this long (several events often arrive together). */
  invalidateDelayMs?: number;
}

export interface EventSync {
  handle(event: ServiceEvent): void;
  dispose(): void;
}

/** Applies realtime events to the query cache. Used by `useRealtimeSync`; exported for tests. */
export function createEventSync(client: QueryClient, opts: EventSyncOptions): EventSync {
  const delay = opts.invalidateDelayMs ?? 300;
  const pending = new Map<string, QueryKey>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    timer = null;
    const keys = [...pending.values()];
    pending.clear();
    for (const queryKey of keys) void client.invalidateQueries({ queryKey });
  };

  const invalidate = (queryKey: QueryKey) => {
    pending.set(JSON.stringify(queryKey), queryKey);
    timer ??= setTimeout(flush, delay);
  };

  /** Fresh booking with its trip, for the reminder texts and times. */
  const syncReminders = async (bookingId: ID) => {
    try {
      const ctx = await client.fetchQuery({
        queryKey: qk.booking(bookingId),
        queryFn: () => services.rides.getBooking(bookingId),
        staleTime: 0,
      });
      await scheduleRideReminders(ctx);
    } catch (e) {
      logger.warn('ride reminders: could not schedule', e);
    }
  };

  const onBooking = (booking: Booking) => {
    const before = cachedBooking(client, booking.id)?.booking.status;
    const found = applyBooking(client, booking);
    const me = opts.myId();
    // New to the cache (a new request on one of my trips), or a new status: what the server shows with
    // a booking depends on its status (the driver's full plate, the trip's riders and group chat), and
    // the event carries only the booking, so the copies are refetched.
    const refetch = !found || before !== booking.status;
    if (refetch && (booking.riderId === me || booking.driverId === me)) invalidate(qk.booking(booking.id));
    if (refetch && booking.riderId === me) invalidate(qk.myBookings());
    if (refetch && booking.driverId === me) invalidate(qk.tripBookings(booking.tripId));
    if (booking.riderId === me && notificationsSupported()) {
      if (booking.status === 'confirmed') {
        if (opts.remindersOn()) void syncReminders(booking.id);
      } else if (booking.status !== 'requested') {
        void cancelRideReminders(booking.id);
      }
    }
  };

  const onTrip = (trip: Trip) => {
    const found = applyTrip(client, trip);
    if (!found && trip.driverId === opts.myId()) invalidate(qk.myTrips());
    // The driver's public list filters by status and free seats.
    invalidate(qk.driverTrips(trip.driverId));
    // New time or a cancelled trip: move my reminders with it.
    if (notificationsSupported() && opts.remindersOn()) {
      const mine = client.getQueryData<BookingWithContext[]>(qk.myBookings()) ?? [];
      for (const b of mine) {
        if (b.trip.id === trip.id && b.booking.status === 'confirmed') void scheduleRideReminders({ ...b, trip });
      }
    }
  };

  const handle = (event: ServiceEvent) => {
    switch (event.type) {
      case 'report.upserted':
        upsertReport(client, event.report);
        break;
      case 'report.removed':
        removeReport(client, event.reportId);
        break;
      case 'traffic.updated':
        replaceAreaLists(client, 'traffic', event.segments, (s, center, radiusM) =>
          s.geometry.some((p) => distanceM(center, p) <= radiusM),
        );
        break;
      case 'presence.updated':
        replaceAreaLists(client, 'presence', event.users, (u, center, radiusM) => distanceM(center, u.location) <= radiusM);
        break;
      case 'message.upserted':
        patchWhenLoaded(client, qk.messages(event.message.threadId), () => upsertMessage(client, event.message));
        // Their message arrived: they stopped typing.
        if (event.message.senderId !== 'system' && event.message.senderId !== opts.myId()) {
          useTypingStore.getState().setTyping(event.message.threadId, event.message.senderId, false);
        }
        break;
      case 'thread.upserted':
        upsertThread(client, event.thread);
        break;
      case 'typing':
        if (event.userId !== opts.myId()) useTypingStore.getState().setTyping(event.threadId, event.userId, event.isTyping);
        break;
      case 'booking.upserted':
        onBooking(event.booking);
        break;
      case 'trip.upserted':
        onTrip(event.trip);
        break;
      case 'live.updated':
        client.setQueryData(qk.liveTrip(event.state.tripId), event.state);
        break;
      case 'me.updated':
        client.setQueryData(qk.me(), event.me);
        break;
    }
  };

  return {
    handle,
    dispose: () => {
      if (timer) clearTimeout(timer);
      timer = null;
      pending.clear();
    },
  };
}

const myIdNow = (): ID | null => {
  const s = useSessionStore.getState();
  return s.status === 'signedIn' ? s.userId : null;
};

const remindersOnNow = () => useSettingsStore.getState().notifications.rideReminders;

/** Schedules reminders for every confirmed booking of mine (sign-in, reminders switched on, app start). */
async function reconcileReminders(client: QueryClient, isCancelled: () => boolean): Promise<void> {
  try {
    const bookings = await client.fetchQuery({ queryKey: qk.myBookings(), queryFn: () => services.rides.listMyBookings() });
    for (const b of bookings) {
      if (isCancelled()) return;
      if (b.booking.status === 'confirmed') await scheduleRideReminders(b);
    }
  } catch (e) {
    logger.warn('ride reminders: could not sync', e);
  }
}

/** Mounted once, inside the QueryClientProvider. */
export function useRealtimeSync(): void {
  const client = useQueryClient();
  const status = useSessionStore((s) => s.status);
  const myId = useSessionStore((s) => (s.status === 'signedIn' ? s.userId : null));
  const remindersOn = useSettingsStore((s) => s.notifications.rideReminders);

  // Realtime events → cache.
  useEffect(() => {
    const sync = createEventSync(client, { myId: myIdNow, remindersOn: remindersOnNow });
    const unsubscribe = services.realtime.subscribe(sync.handle);
    return () => {
      unsubscribe();
      sync.dispose();
    };
  }, [client]);

  // Server texts (demo names, replies, thread titles) come in the UI language.
  useEffect(() => {
    const onLanguageChanged = () => void client.invalidateQueries({ predicate: isBackendQuery });
    i18n.on('languageChanged', onLanguageChanged);
    return () => i18n.off('languageChanged', onLanguageChanged);
  }, [client]);

  // Another user (or nobody): drop everything that was fetched for the previous one.
  useEffect(
    () =>
      useSessionStore.subscribe((state, prev) => {
        const id = state.status === 'signedIn' ? state.userId : null;
        const before = prev.status === 'signedIn' ? prev.userId : null;
        if (id === before) return;
        useTypingStore.getState().clear();
        void client.resetQueries({ predicate: isBackendQuery });
      }),
    [client],
  );

  // Ride reminders follow the session and the setting.
  useEffect(() => {
    if (!notificationsSupported() || status === 'unknown') return;
    if (!myId || !remindersOn) {
      void cancelAllRideReminders();
      return;
    }
    let cancelled = false;
    void reconcileReminders(client, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [client, status, myId, remindersOn]);
}
