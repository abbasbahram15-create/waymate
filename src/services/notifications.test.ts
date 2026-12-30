/**
 * Ride reminders (plan F2): 20:00 the evening before and 30 min before departure, in Baghdad time
 * whatever the device's time zone; silent; replaced when scheduled again; no-ops on web.
 */
import type { NotificationRequestInput } from 'expo-notifications';
import { Platform } from 'react-native';

import { useSettingsStore } from '@/stores/settings-store';
import { setLogSink } from '@/utils/logger';

import { THURSDAY_NOON, driverBackend } from './mock/test-helpers';
import {
  cancelAllRideReminders,
  cancelRideReminders,
  ensureNotificationPermission,
  RIDE_REMINDER_VIBRATION,
  rideReminderContent,
  rideReminderId,
  rideReminderTimes,
  scheduleRideReminders,
} from './notifications';
import type { BookingWithContext } from './types';

interface Handler {
  handleNotification: (notification: { request: { identifier: string } }) => Promise<Record<string, boolean>>;
}

/** The foreground behaviour the app asks for, for a notification with this id. */
function foregroundBehavior(handler: Handler, identifier: string): Promise<Record<string, boolean>> {
  return handler.handleNotification({ request: { identifier } });
}

const mockScheduled = new Map<string, NotificationRequestInput>();
const mockPermission = { granted: true, canAskAgain: true, status: 'granted' };

const mockNotifications = {
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ ...mockPermission })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true, status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async (request: NotificationRequestInput) => {
    mockScheduled.set(request.identifier ?? '', request);
    return request.identifier ?? '';
  }),
  cancelScheduledNotificationAsync: jest.fn(async (identifier: string) => {
    mockScheduled.delete(identifier);
  }),
  getAllScheduledNotificationsAsync: jest.fn(async () =>
    [...mockScheduled.values()].map((r) => ({ identifier: r.identifier ?? '', content: r.content, trigger: r.trigger })),
  ),
};

jest.mock('expo-notifications', () => mockNotifications);

/** Trip tomorrow (Friday 2026-12-11) at 07:30 Baghdad; "now" is Thursday 12:00 Baghdad. */
const NOW = THURSDAY_NOON.getTime();
let ride: BookingWithContext;
let warnings: string[];

beforeAll(async () => {
  const { backend } = await driverBackend();
  const mine = await backend.services.rides.listMyBookings();
  const confirmed = mine.find((b) => b.booking.status === 'confirmed');
  backend.dispose();
  if (!confirmed) throw new Error('The seed has no confirmed booking for me');
  ride = { ...confirmed, trip: { ...confirmed.trip, date: '2026-12-11', departureTime: '07:30' } };
});

beforeEach(() => {
  warnings = [];
  setLogSink((level, message) => {
    if (level === 'warn') warnings.push(message);
  });
  useSettingsStore.getState().setLanguage('en');
});

afterEach(() => {
  mockScheduled.clear();
  Object.assign(mockPermission, { granted: true, canAskAgain: true, status: 'granted' });
  jest.clearAllMocks();
  jest.restoreAllMocks();
  setLogSink(null);
});

const scheduledTimes = () =>
  Object.fromEntries(
    [...mockScheduled.values()].map((r) => {
      const trigger = r.trigger as { date: Date };
      return [r.identifier, trigger.date.toISOString()];
    }),
  );

describe('rideReminderTimes', () => {
  it('fires at 20:00 the evening before and 30 min before departure, Baghdad time', () => {
    const times = rideReminderTimes({ date: '2026-12-11', departureTime: '07:30' });
    expect(times.evening.toISOString()).toBe('2026-12-10T17:00:00.000Z');
    expect(times.soon.toISOString()).toBe('2026-12-11T04:00:00.000Z');
  });

  it('handles a departure just after midnight', () => {
    const times = rideReminderTimes({ date: '2026-12-11', departureTime: '00:15' });
    expect(times.evening.toISOString()).toBe('2026-12-10T17:00:00.000Z');
    expect(times.soon.toISOString()).toBe('2026-12-10T20:45:00.000Z');
  });
});

describe('rideReminderContent', () => {
  it('says when, with whom and where, in the chosen language', () => {
    const evening = rideReminderContent(ride, 'evening', 'en');
    expect(evening.title).toBe('Your ride is tomorrow at 7:30 AM');
    expect(evening.body).toContain(`from ${ride.trip.from.label} to ${ride.trip.to.label}`);

    const soon = rideReminderContent(ride, 'soon', 'en');
    expect(soon.title).toBe('Your ride leaves in 30 min');
    expect(soon.body).toContain(ride.booking.pickup.label);

    const arabic = rideReminderContent(ride, 'evening', 'ar');
    expect(arabic.title).toContain('رحلتك غداً');
    expect(arabic.title).toContain('٧:٣٠');
  });
});

describe('scheduleRideReminders (native)', () => {
  it('schedules both silent reminders with fixed ids, opening the booking', async () => {
    await expect(scheduleRideReminders(ride, NOW)).resolves.toBe(2);

    expect(scheduledTimes()).toEqual({
      [rideReminderId(ride.booking.id, 'evening')]: '2026-12-10T17:00:00.000Z',
      [rideReminderId(ride.booking.id, 'soon')]: '2026-12-11T04:00:00.000Z',
    });
    const soon = mockScheduled.get(rideReminderId(ride.booking.id, 'soon'));
    expect(soon?.content).toMatchObject({
      title: 'Your ride leaves in 30 min',
      sound: false,
      // Android posts a reminder that neither sounds nor vibrates without a banner.
      vibrate: [...RIDE_REMINDER_VIBRATION],
      data: { bookingId: ride.booking.id, url: `/bookings/${ride.booking.id}` },
    });
    expect(RIDE_REMINDER_VIBRATION.some((ms) => ms > 0)).toBe(true);
    expect(mockNotifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    const handler = mockNotifications.setNotificationHandler.mock.calls[0][0] as Handler;
    // iOS (the test platform): a banner, never a sound.
    await expect(foregroundBehavior(handler, rideReminderId(ride.booking.id, 'soon'))).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });
  });

  it('replaces earlier reminders instead of adding more', async () => {
    await scheduleRideReminders(ride, NOW);
    const moved = { ...ride, trip: { ...ride.trip, departureTime: '09:00' } };
    await scheduleRideReminders(moved, NOW);
    expect(mockScheduled.size).toBe(2);
    expect(scheduledTimes()[rideReminderId(ride.booking.id, 'soon')]).toBe('2026-12-11T05:30:00.000Z');
  });

  it('skips a reminder whose time has passed', async () => {
    const lateEvening = Date.parse('2026-12-10T18:00:00.000Z'); // 21:00 in Baghdad
    await expect(scheduleRideReminders(ride, lateEvening)).resolves.toBe(1);
    expect(Object.keys(scheduledTimes())).toEqual([rideReminderId(ride.booking.id, 'soon')]);
  });

  it('removes the reminders of a booking that is no longer confirmed, or a cancelled trip', async () => {
    await scheduleRideReminders(ride, NOW);
    await expect(scheduleRideReminders({ ...ride, booking: { ...ride.booking, status: 'cancelled' } }, NOW)).resolves.toBe(0);
    expect(mockScheduled.size).toBe(0);

    await scheduleRideReminders(ride, NOW);
    await expect(scheduleRideReminders({ ...ride, trip: { ...ride.trip, status: 'cancelled' } }, NOW)).resolves.toBe(0);
    expect(mockScheduled.size).toBe(0);
  });

  it('never asks for permission; without it nothing is scheduled', async () => {
    Object.assign(mockPermission, { granted: false, canAskAgain: true, status: 'undetermined' });
    await expect(scheduleRideReminders(ride, NOW)).resolves.toBe(0);
    expect(mockScheduled.size).toBe(0);
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('runs in call order: a cancel right after a schedule wins', async () => {
    const scheduling = scheduleRideReminders(ride, NOW);
    const cancelling = cancelRideReminders(ride.booking.id);
    await Promise.all([scheduling, cancelling]);
    expect(mockScheduled.size).toBe(0);
  });

  it('swallows failures (reminders are best effort) and logs a warning', async () => {
    mockNotifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error('boom'));
    await expect(scheduleRideReminders(ride, NOW)).resolves.toBe(0);
    expect(warnings).toEqual(['notifications: schedule failed']);
    // The queue keeps working after a failure.
    await expect(scheduleRideReminders(ride, NOW)).resolves.toBe(2);
  });

  it('cancels only ride reminders when all are cancelled', async () => {
    await scheduleRideReminders(ride, NOW);
    mockScheduled.set('other', { identifier: 'other', content: { title: 'x' }, trigger: null });
    await cancelAllRideReminders();
    expect([...mockScheduled.keys()]).toEqual(['other']);
  });
});

describe('ensureNotificationPermission', () => {
  it('asks only when the answer is not decided yet, without sound', async () => {
    await expect(ensureNotificationPermission()).resolves.toBe(true);
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();

    Object.assign(mockPermission, { granted: false, canAskAgain: true, status: 'undetermined' });
    await expect(ensureNotificationPermission()).resolves.toBe(true);
    expect(mockNotifications.requestPermissionsAsync).toHaveBeenCalledWith({
      ios: { allowAlert: true, allowBadge: false, allowSound: false },
    });

    jest.clearAllMocks();
    Object.assign(mockPermission, { granted: false, canAskAgain: false, status: 'denied' });
    await expect(ensureNotificationPermission()).resolves.toBe(false);
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});

describe('on web', () => {
  it('does nothing and never loads the native module', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    await expect(scheduleRideReminders(ride, NOW)).resolves.toBe(0);
    await expect(cancelRideReminders(ride.booking.id)).resolves.toBeUndefined();
    await expect(cancelAllRideReminders()).resolves.toBeUndefined();
    await expect(ensureNotificationPermission()).resolves.toBe(false);
    for (const fn of Object.values(mockNotifications)) {
      if (jest.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled();
    }
  });
});

describe('Android', () => {
  it('has a silent channel, named in the app language and renamed when the language changes', async () => {
    // A fresh copy of the module (it configures once per app run), with its own i18n and settings.
    let fresh!: {
      i18n: typeof import('@/i18n').i18n;
      settings: typeof useSettingsStore;
      configure: typeof import('./notifications').configureNotifications;
    };
    /* eslint-disable @typescript-eslint/no-require-imports -- the same modules (and mocks) the app gets, loaded again */
    jest.isolateModules(() => {
      fresh = {
        i18n: (require('@/i18n') as typeof import('@/i18n')).i18n,
        settings: (require('@/stores/settings-store') as typeof import('@/stores/settings-store')).useSettingsStore,
        configure: (require('./notifications') as typeof import('./notifications')).configureNotifications,
      };
    });
    /* eslint-enable @typescript-eslint/no-require-imports */
    // React Native resolves `Platform` on each access, so the copy sees this shared instance.
    jest.replaceProperty(Platform, 'OS', 'android');
    await fresh.settings.persist.rehydrate();
    fresh.settings.getState().setLanguage('ckb');

    await fresh.configure();
    await fresh.configure();
    expect(mockNotifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenCalledWith('ride-reminders', {
      name: 'بیرخستنەوەی گەشت',
      importance: mockNotifications.AndroidImportance.HIGH,
      sound: null,
      enableVibrate: true,
    });

    await fresh.i18n.changeLanguage('ar');
    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenCalledTimes(2);
    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenLastCalledWith(
      'ride-reminders',
      expect.objectContaining({ name: 'تذكيرات الرحلات', sound: null }),
    );

    // In the foreground, ride reminders (which carry no sound) may vibrate, so Android shows their banner;
    // anything else stays silent.
    const handler = mockNotifications.setNotificationHandler.mock.calls[0][0] as Handler;
    await expect(foregroundBehavior(handler, rideReminderId('b1', 'soon'))).resolves.toMatchObject({
      shouldShowBanner: true,
      shouldPlaySound: true,
    });
    await expect(foregroundBehavior(handler, 'chat-message-1')).resolves.toMatchObject({
      shouldShowBanner: true,
      shouldPlaySound: false,
    });
  });
});
