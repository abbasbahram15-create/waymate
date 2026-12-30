/**
 * Local ride reminders (SPEC §6): 20:00 the evening before and 30 min before departure, Baghdad time,
 * only when the user allowed notifications (we never prompt from here; the permissions screen does, with
 * `ensureNotificationPermission`). Silent: never a sound (a banner and, on Android, a vibration). Every
 * function is a no-op on web.
 *
 * Reminders use fixed identifiers per booking (`ride-reminder:<bookingId>:evening|soon`), so scheduling
 * again replaces them and cancelling needs no stored state.
 *
 * expo-notifications is required lazily, on native only: importing it on web or in Expo Go logs warnings.
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { i18n } from '@/i18n';
import { getFormat } from '@/i18n/format';
import { useSettingsStore } from '@/stores/settings-store';
import { logger } from '@/utils/logger';
import { firstName } from '@/utils/privacy';
import { addDays, toInstant } from '@/utils/time';

import type { BookingWithContext, ID, LanguageCode, PublicProfile, Trip } from './types';

type NotificationsModule = typeof import('expo-notifications');

export type RideReminderKind = 'evening' | 'soon';

export const RIDE_REMINDER_CHANNEL = 'ride-reminders';
/** Baghdad clock time of the reminder the evening before. */
export const EVENING_REMINDER_TIME = '20:00';
/** Minutes before departure of the second reminder. */
export const SOON_REMINDER_MIN = 30;
const ID_PREFIX = 'ride-reminder:';
/** Reminders closer than this to now are skipped (they would fire immediately). */
const MIN_LEAD_MS = 60_000;
/**
 * Android: a reminder needs a vibration of its own to alert. expo-notifications posts a notification that
 * neither sounds nor vibrates as silent (no heads-up banner, whatever the channel says). Android 8+
 * vibrates with the channel's pattern; this one is used on older versions.
 */
export const RIDE_REMINDER_VIBRATION: readonly number[] = [0, 250, 250, 250];

const KINDS: readonly RideReminderKind[] = ['evening', 'soon'];

export function notificationsSupported(): boolean {
  return Platform.OS !== 'web';
}

let loaded: NotificationsModule | null = null;

/** The native module, required on first use (never on web, where nothing here runs). */
function load(): NotificationsModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- native only, loaded on first use (see above)
  loaded ??= require('expo-notifications') as NotificationsModule;
  return loaded;
}

/** Runs `fn` with the module on native; logs and swallows failures (reminders are best effort). */
async function withModule<T>(name: string, fallback: T, fn: (n: NotificationsModule) => Promise<T>): Promise<T> {
  if (!notificationsSupported()) return fallback;
  try {
    return await fn(load());
  } catch (e) {
    logger.warn(`notifications: ${name} failed`, e);
    return fallback;
  }
}

export function rideReminderId(bookingId: ID, kind: RideReminderKind): string {
  return `${ID_PREFIX}${bookingId}:${kind}`;
}

/** When the reminders for a trip fire. */
export function rideReminderTimes(trip: Pick<Trip, 'date' | 'departureTime'>): Record<RideReminderKind, Date> {
  const departure = toInstant(trip.date, trip.departureTime);
  return {
    evening: toInstant(addDays(trip.date, -1), EVENING_REMINDER_TIME),
    soon: new Date(departure.getTime() - SOON_REMINDER_MIN * 60_000),
  };
}

function nameOf(profile: PublicProfile, language: LanguageCode): string {
  return firstName(profile.altNames?.[language] ?? profile.displayName);
}

/** Title and text of a reminder, in `language`. */
export function rideReminderContent(
  ctx: BookingWithContext,
  kind: RideReminderKind,
  language: LanguageCode,
): { title: string; body: string } {
  const f = getFormat(language, useSettingsStore.getState().digits);
  const t = i18n.getFixedT(language, 'system');
  const driver = nameOf(ctx.driver.profile, language);
  if (kind === 'evening') {
    return {
      title: t('notifications.eveningTitle', { time: f.tripTime(ctx.trip.departureTime) }),
      body: t('notifications.eveningBody', { driver, from: ctx.trip.from.label, to: ctx.trip.to.label }),
    };
  }
  return {
    title: t('notifications.soonTitle', { duration: f.duration(SOON_REMINDER_MIN * 60) }),
    body: t('notifications.soonBody', { driver, pickup: ctx.booking.pickup.label }),
  };
}

let configured = false;

/** The Android channel, named in `language` (the system settings list it). Creating it again renames it. */
async function setRideChannel(n: NotificationsModule, language: string): Promise<void> {
  // HIGH = a heads-up banner; the channel has no sound (the app is silent), only a vibration.
  await n.setNotificationChannelAsync(RIDE_REMINDER_CHANNEL, {
    name: i18n.getFixedT(language, 'system')('notifications.channelName'),
    importance: n.AndroidImportance.HIGH,
    sound: null,
    enableVibrate: true,
  });
}

function isRideReminder(notification: { request: { identifier: string } }): boolean {
  return notification.request.identifier.startsWith(ID_PREFIX);
}

/**
 * Foreground display (banner, never a sound) and the Android channel. Call once at start-up (after the
 * settings are loaded: the channel is named in the app language); scheduling calls it too.
 */
export async function configureNotifications(): Promise<void> {
  if (configured) return;
  await withModule('configure', undefined, async (n) => {
    n.setNotificationHandler({
      handleNotification: async (notification) => ({
        shouldShowBanner: true,
        shouldShowList: true,
        // On Android this flag also allows vibration, and a notification that neither sounds nor vibrates
        // gets no heads-up banner. Ride reminders carry no sound (`sound: false`, a channel without one),
        // so for them it only lets the banner and the vibration through. Anything else stays silent.
        shouldPlaySound: Platform.OS === 'android' && isRideReminder(notification),
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android') {
      await setRideChannel(n, useSettingsStore.getState().language ?? i18n.language);
      i18n.on('languageChanged', (language: string) => {
        void withModule('channel rename', undefined, (m) => setRideChannel(m, language));
      });
    }
    configured = true;
  });
}

/** True when notifications are allowed (never prompts). */
export async function hasNotificationPermission(): Promise<boolean> {
  return withModule('permission check', false, async (n) => (await n.getPermissionsAsync()).granted);
}

/** Asks for permission if it was not decided yet. Resolves true when notifications are allowed. */
export async function ensureNotificationPermission(): Promise<boolean> {
  return withModule('permission request', false, async (n) => {
    const current = await n.getPermissionsAsync();
    if (current.granted || !current.canAskAgain) return current.granted;
    const asked = await n.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: false } });
    return asked.granted;
  });
}

// Scheduling and cancelling run one at a time, in call order, so a cancel never overtakes a schedule.
let queue: Promise<unknown> = Promise.resolve();

function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

async function cancelNow(bookingId: ID): Promise<void> {
  await withModule('cancel', undefined, async (n) => {
    for (const kind of KINDS) await n.cancelScheduledNotificationAsync(rideReminderId(bookingId, kind));
  });
}

async function scheduleNow(ctx: BookingWithContext, now: number): Promise<number> {
  await cancelNow(ctx.booking.id);
  if (ctx.booking.status !== 'confirmed' || ctx.trip.status === 'cancelled') return 0;
  if (!(await hasNotificationPermission())) return 0;
  await configureNotifications();
  const language = useSettingsStore.getState().language ?? 'en';
  const times = rideReminderTimes(ctx.trip);
  return withModule('schedule', 0, async (n) => {
    let count = 0;
    for (const kind of KINDS) {
      const at = times[kind];
      if (at.getTime() - now < MIN_LEAD_MS) continue;
      await n.scheduleNotificationAsync({
        identifier: rideReminderId(ctx.booking.id, kind),
        content: {
          ...rideReminderContent(ctx, kind, language),
          sound: false,
          vibrate: [...RIDE_REMINDER_VIBRATION],
          data: { bookingId: ctx.booking.id, url: `/bookings/${ctx.booking.id}` },
        },
        trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: at, channelId: RIDE_REMINDER_CHANNEL },
      });
      count++;
    }
    return count;
  });
}

/**
 * Schedules both reminders for a confirmed booking (replacing earlier ones). Skips reminders whose time
 * has passed, and everything when the booking is not confirmed or permission is missing.
 * Resolves the number of reminders scheduled.
 */
export function scheduleRideReminders(ctx: BookingWithContext, now: number = Date.now()): Promise<number> {
  if (!notificationsSupported()) return Promise.resolve(0);
  return serial(() => scheduleNow(ctx, now));
}

export function cancelRideReminders(bookingId: ID): Promise<void> {
  if (!notificationsSupported()) return Promise.resolve();
  return serial(() => cancelNow(bookingId));
}

/** Cancels every ride reminder (sign-out, reminders switched off). */
export function cancelAllRideReminders(): Promise<void> {
  if (!notificationsSupported()) return Promise.resolve();
  return serial(() =>
    withModule('cancel all', undefined, async (n) => {
      const scheduled = await n.getAllScheduledNotificationsAsync();
      for (const request of scheduled) {
        if (request.identifier.startsWith(ID_PREFIX)) await n.cancelScheduledNotificationAsync(request.identifier);
      }
    }),
  );
}

/** Booking ids the app creates: letters, digits, `-` and `_` only, so a payload can never steer to another route. */
const BOOKING_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
/** The navigator may not be mounted yet when the app was launched by a tap: try again a few times. */
const NAVIGATE_RETRY_MS = 250;
const NAVIGATE_ATTEMPTS = 8;

/** The booking id in a notification's data, when it is a valid one. */
export function bookingIdFromNotificationData(data: unknown): ID | null {
  if (typeof data !== 'object' || data === null) return null;
  const id = (data as { bookingId?: unknown }).bookingId;
  return typeof id === 'string' && BOOKING_ID_PATTERN.test(id) ? id : null;
}

function openBooking(bookingId: ID, attemptsLeft = NAVIGATE_ATTEMPTS): void {
  try {
    router.push(`/bookings/${bookingId}`);
  } catch (e) {
    if (attemptsLeft <= 1) {
      logger.warn('notifications: could not open the booking', e);
      return;
    }
    setTimeout(() => openBooking(bookingId, attemptsLeft - 1), NAVIGATE_RETRY_MS);
  }
}

/**
 * Tapping a booking notification (ride reminder) opens `/bookings/<id>`, also when the tap launched the
 * app. Call once, from the root layout, with `enabled` true once the navigator is mounted. A no-op on web.
 */
export function useNotificationTapRouting(enabled = true): void {
  useEffect(() => {
    if (!enabled || !notificationsSupported()) return undefined;
    let n: NotificationsModule;
    try {
      n = load();
    } catch (e) {
      logger.warn('notifications: tap routing unavailable', e);
      return undefined;
    }
    const handle = (response: import('expo-notifications').NotificationResponse): void => {
      if (response.actionIdentifier !== n.DEFAULT_ACTION_IDENTIFIER) return;
      const bookingId = bookingIdFromNotificationData(response.notification?.request?.content?.data);
      if (bookingId) openBooking(bookingId);
    };
    const subscription = n.addNotificationResponseReceivedListener(handle);
    // Cold start: the tap that launched the app arrived before this listener existed. This runs in
    // the root layout, so a malformed native response must never take the whole app down.
    try {
      const last = n.getLastNotificationResponse();
      if (last) {
        handle(last);
        n.clearLastNotificationResponse();
      }
    } catch (e) {
      logger.warn('notifications: could not read the launch notification', e);
    }
    return () => subscription.remove();
  }, [enabled]);
}
