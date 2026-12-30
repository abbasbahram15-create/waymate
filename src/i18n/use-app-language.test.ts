/**
 * Native layout direction. React Native reads the direction once per start:
 * `isRTL = forceRTL || (allowRTL && the phone's language is RTL)` (RN `I18nUtil.kt` / `RCTI18nUtil.m`).
 * The fake below keeps the two persisted flags and the phone's language, so each test checks what the
 * NEXT start will look like, not just which calls were made. Most phones in Iraq are set to Arabic or
 * Kurdish, so "English on a right-to-left phone" is the case that matters most.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { reloadAppAsync } from 'expo';
import { DevSettings, I18nManager, Platform } from 'react-native';

import type { LanguageCode } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';

import { setAppLanguage, settleLaunchDirection, useLanguageSync } from './use-app-language';

jest.mock('expo', () => ({ ...jest.requireActual('expo'), reloadAppAsync: jest.fn(() => Promise.resolve()) }));

const reload = jest.mocked(reloadAppAsync);

/** What the phone and React Native's persisted flags look like. */
const device = {
  /** The phone's (iOS: the app's preferred) language is right to left. */
  rtlLocale: false,
  /** Persisted flags; these are React Native's defaults. */
  allowRTL: true,
  forceRTL: false,
  /** Direction of the running session (fixed until the next start). */
  sessionRTL: false,
  /** False on a build where RTL cannot take effect (e.g. Android without `supportsRtl`). */
  rtlSupported: true,
};

/** The direction React Native would pick on the next start. */
function nextStartIsRTL(): boolean {
  return device.rtlSupported && (device.forceRTL || (device.allowRTL && device.rtlLocale));
}

/** A cold start (or a reload): the session takes the direction the flags give. */
function start(): void {
  device.sessionRTL = nextStartIsRTL();
}

function phone(opts: { rtlLocale: boolean; allowRTL?: boolean; forceRTL?: boolean; rtlSupported?: boolean }): void {
  device.rtlLocale = opts.rtlLocale;
  device.allowRTL = opts.allowRTL ?? true;
  device.forceRTL = opts.forceRTL ?? false;
  device.rtlSupported = opts.rtlSupported ?? true;
  start();
}

async function storeLanguage(language: LanguageCode | null): Promise<void> {
  await act(async () => {
    useSettingsStore.setState({ language, hydrated: true });
  });
}

/** Runs a direction change to the end, including the short wait before the reload. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  await act(async () => {
    await jest.runAllTimersAsync();
  });
  return promise;
}

const allowRTL = jest.spyOn(I18nManager, 'allowRTL');
const forceRTL = jest.spyOn(I18nManager, 'forceRTL');

beforeAll(() => {
  allowRTL.mockImplementation((value: boolean) => {
    device.allowRTL = value;
  });
  forceRTL.mockImplementation((value: boolean) => {
    device.forceRTL = value;
  });
  Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => device.sessionRTL });
});

beforeEach(async () => {
  jest.useFakeTimers();
  reload.mockClear();
  allowRTL.mockClear();
  forceRTL.mockClear();
  await AsyncStorage.clear();
  await storeLanguage(null);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('setAppLanguage on a phone', () => {
  it('English on an Arabic or Kurdish phone: lays out left to right after one reload', async () => {
    phone({ rtlLocale: true });
    expect(device.sessionRTL).toBe(true);

    await settle(setAppLanguage('en'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(nextStartIsRTL()).toBe(false);

    // After the reload the session is left to right, and picking English again changes nothing.
    start();
    expect(device.sessionRTL).toBe(false);
    await settle(setAppLanguage('en'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(nextStartIsRTL()).toBe(false);
  });

  it('Arabic on an English phone: lays out right to left after one reload', async () => {
    phone({ rtlLocale: false });

    await settle(setAppLanguage('ar'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(nextStartIsRTL()).toBe(true);
  });

  it('does not reload when the direction already matches, and pins it to the app language', async () => {
    phone({ rtlLocale: true });

    await settle(setAppLanguage('ckb'));
    await settle(setAppLanguage('ar'));
    expect(reload).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().language).toBe('ar');

    // Changing the phone to English later does not flip Arabic to left to right.
    device.rtlLocale = false;
    expect(nextStartIsRTL()).toBe(true);
  });

  it('keeps English left to right when the phone is later switched to Arabic', async () => {
    phone({ rtlLocale: false });
    await settle(setAppLanguage('en'));
    expect(reload).not.toHaveBeenCalled();

    device.rtlLocale = true;
    expect(nextStartIsRTL()).toBe(false);
  });

  it('falls back to the developer reload when the app reload is unavailable', async () => {
    phone({ rtlLocale: false });
    reload.mockRejectedValueOnce(new Error('not available'));
    const devReload = jest.spyOn(DevSettings, 'reload').mockImplementation(() => undefined);

    await settle(setAppLanguage('ar'));
    expect(devReload).toHaveBeenCalledTimes(1);
    devReload.mockRestore();
  });
});

describe('settleLaunchDirection (start-up)', () => {
  it('reloads once when the stored language and the session disagree (flags from an older build)', async () => {
    // An older build stored English but only cleared forceRTL: an Arabic phone still started mirrored.
    phone({ rtlLocale: true, allowRTL: true, forceRTL: false });
    await storeLanguage('en');

    expect(await settle(settleLaunchDirection())).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(nextStartIsRTL()).toBe(false);

    start();
    expect(await settle(settleLaunchDirection())).toBe('settled');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads in a loop when a reload cannot change the direction', async () => {
    phone({ rtlLocale: false, rtlSupported: false });
    await storeLanguage('ar');

    expect(await settle(settleLaunchDirection())).toBe('reloading');
    start(); // still left to right
    expect(await settle(settleLaunchDirection())).toBe('settled');
    start();
    expect(await settle(settleLaunchDirection())).toBe('settled');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('tries again for a later mismatch once a start has matched', async () => {
    phone({ rtlLocale: true, allowRTL: true, forceRTL: false });
    await storeLanguage('en');
    await settle(settleLaunchDirection());
    start();
    await settle(settleLaunchDirection()); // matched: the guard is cleared

    // Flags lost (e.g. restored from a backup without them) while the stored language survived.
    phone({ rtlLocale: true });
    expect(await settle(settleLaunchDirection())).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('leaves the flags alone while no language is chosen, so the language screen keeps the phone direction', async () => {
    phone({ rtlLocale: true });

    expect(await settle(settleLaunchDirection())).toBe('settled');
    expect(allowRTL).not.toHaveBeenCalled();
    expect(forceRTL).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does nothing on web (the direction switches live there)', async () => {
    phone({ rtlLocale: true });
    await storeLanguage('en');
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      expect(await settle(settleLaunchDirection())).toBe('settled');
      await settle(setAppLanguage('ar'));
      expect(allowRTL).not.toHaveBeenCalled();
      expect(forceRTL).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
    } finally {
      os.restore();
    }
  });
});

describe('useLanguageSync', () => {
  it('writes the flags for a stored language without reloading, and leaves them alone without one', async () => {
    phone({ rtlLocale: true });
    await renderHook(() => useLanguageSync());
    expect(allowRTL).not.toHaveBeenCalled();
    expect(forceRTL).not.toHaveBeenCalled();

    await storeLanguage('en');
    expect(nextStartIsRTL()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
