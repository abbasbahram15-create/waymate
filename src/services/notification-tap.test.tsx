import { act, renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { setLogSink } from '@/utils/logger';

import { useNotificationTapRouting } from './notifications';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (path: string) => mockPush(path) } }));

type Listener = (response: unknown) => void;
let listener: Listener | null = null;
const mockRemove = jest.fn();
let mockLast: unknown = null;
const mockNotifications = {
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  addNotificationResponseReceivedListener: jest.fn((l: Listener) => {
    listener = l;
    return { remove: mockRemove };
  }),
  getLastNotificationResponse: jest.fn(() => mockLast),
  clearLastNotificationResponse: jest.fn(),
};
jest.mock('expo-notifications', () => mockNotifications);

const DEFAULT = mockNotifications.DEFAULT_ACTION_IDENTIFIER;
const tap = (data: unknown, actionIdentifier = DEFAULT) => ({
  actionIdentifier,
  notification: { request: { content: { data } } },
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  listener = null;
  mockLast = null;
  setLogSink(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
});

describe('useNotificationTapRouting', () => {
  it('opens the booking of a tapped notification and stops listening on unmount', async () => {
    const hook = await renderHook(() => useNotificationTapRouting());
    expect(listener).not.toBeNull();
    await act(async () => listener?.(tap({ bookingId: 'bk-me-ahmed', url: '/bookings/bk-me-ahmed' })));
    expect(mockPush).toHaveBeenCalledWith('/bookings/bk-me-ahmed');
    await hook.unmount();
    expect(mockRemove).toHaveBeenCalled();
  });

  it('handles the tap that launched the app, once', async () => {
    mockLast = tap({ bookingId: 'bk-me-mustafa' });
    await renderHook(() => useNotificationTapRouting());
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/bookings/bk-me-mustafa');
    expect(mockNotifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it('ignores invalid booking ids, other actions and missing data', async () => {
    await renderHook(() => useNotificationTapRouting());
    await act(async () => {
      listener?.(tap({ bookingId: '../settings' }));
      listener?.(tap({ bookingId: 'a/b' }));
      listener?.(tap({ bookingId: 42 }));
      listener?.(tap({ url: '/settings' }));
      listener?.(tap(undefined));
      listener?.(tap({ bookingId: 'bk-1' }, 'dismiss'));
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('does nothing on web', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    await renderHook(() => useNotificationTapRouting());
    expect(mockNotifications.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
  });

  it('retries while the navigator is not ready yet', async () => {
    mockLast = tap({ bookingId: 'bk-1' });
    mockPush.mockImplementationOnce(() => {
      throw new Error('not mounted');
    });
    await renderHook(() => useNotificationTapRouting());
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockPush).toHaveBeenCalledTimes(2);
  });
});

describe('useNotificationTapRouting enabled flag', () => {
  it('waits until enabled', async () => {
    const hook = await renderHook((enabled: boolean) => useNotificationTapRouting(enabled), { initialProps: false });
    expect(mockNotifications.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
    await hook.rerender(true);
    expect(mockNotifications.addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
  });
});
