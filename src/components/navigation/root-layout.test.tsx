/**
 * `src/app/_layout.tsx`: the splash stays until the fonts and the start-up are done, a failed font
 * does not block the app, a hung start-up gives up after 8 s with a neutral launch screen (never an
 * onboarding step for a session nobody knows yet), and a start in the wrong layout direction reloads
 * under the splash. Mounts the real AppProviders, root stack and group layouts (web tabs) with stand-in
 * screens.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import * as SplashScreen from 'expo-splash-screen';
import { I18nManager, Text } from 'react-native';
import { create } from 'zustand';

import OnboardingLayout from '@/app/(onboarding)/_layout';
import WebTabsLayout from '@/app/(tabs)/_layout.web';
import * as RootLayoutModule from '@/app/_layout';
import { i18n } from '@/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

import { NotFoundRedirect, OnboardingRedirect } from './onboarding-redirect';
import { APP_ROUTES, DEV_ROUTES, ONBOARDING_ROUTES, TAB_ROUTES } from './root-stack';

interface LaunchState {
  fonts: [boolean, Error | null];
  ready: boolean;
}
const mockLaunch = create<LaunchState>(() => ({ fonts: [false, null], ready: false }));

jest.mock('expo-font', () => ({
  ...jest.requireActual('expo-font'),
  useFonts: () => mockLaunch((s) => s.fonts),
}));
jest.mock('@/services/bootstrap', () => ({
  useAppBootstrap: () => ({ ready: mockLaunch((s) => s.ready) }),
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
  setOptions: jest.fn(),
  hide: jest.fn(),
}));
jest.mock('@/services/queries', () => ({
  useUnreadCount: () => 0,
  useRealtimeSync: () => undefined,
}));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), reloadAppAsync: jest.fn(() => Promise.resolve()) }));
// Notification-tap routing has its own tests (src/services/notification-tap.test.tsx); the native
// emitter mock here has no subscriptions, and these tests are about the splash.
jest.mock('@/services/notifications', () => ({
  ...jest.requireActual('@/services/notifications'),
  useNotificationTapRouting: jest.fn(),
}));

/** Direction of the running native session (React Native reads it once per start). */
const mockSession = { rtl: false };
Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => mockSession.rtl });
const reload = jest.mocked(reloadAppAsync);

function screenText(label: string) {
  return function MockScreen() {
    return <Text>{`screen:${label}`}</Text>;
  };
}

function files() {
  const tree: Record<string, unknown> = {
    _layout: RootLayoutModule,
    '+not-found': NotFoundRedirect,
    '(onboarding)/_layout': OnboardingLayout,
    '(onboarding)/index': OnboardingRedirect,
    '(tabs)/_layout': WebTabsLayout,
  };
  for (const name of TAB_ROUTES) tree[`(tabs)/${name}`] = screenText(`tabs/${name}`);
  for (const name of ONBOARDING_ROUTES) tree[`(onboarding)/${name}`] = screenText(name);
  for (const route of APP_ROUTES) tree[route.name] = screenText(route.name);
  for (const name of DEV_ROUTES) tree[name] = screenText(name);
  return tree as Parameters<typeof renderRouter>[0];
}

const hide = jest.mocked(SplashScreen.hide);

/** A returning user who finished onboarding, as the start-up restores them. */
function restoreReturningUser() {
  useSettingsStore.setState({ language: 'en', digits: 'auto', theme: 'light', hydrated: true });
  useSessionStore.setState({
    status: 'signedIn',
    userId: 'demo-me',
    welcomeSeen: true,
    profileComplete: true,
    permissionsSeen: true,
    driverMode: false,
    hydrated: true,
  });
}

beforeEach(async () => {
  hide.mockClear();
  reload.mockClear();
  mockSession.rtl = false;
  await AsyncStorage.clear();
  mockLaunch.setState({ fonts: [false, null], ready: false });
  restoreReturningUser();
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('root layout', () => {
  it('prevents the splash from hiding on its own', () => {
    expect(SplashScreen.preventAutoHideAsync).toHaveBeenCalled();
  });

  it('keeps the splash until the fonts and the start-up are done', async () => {
    await renderRouter(files(), { initialUrl: '/' });
    expect(screen.queryByText('screen:tabs/index')).toBeNull();

    await act(async () => mockLaunch.setState({ fonts: [true, null] }));
    expect(screen.queryByText('screen:tabs/index')).toBeNull();
    expect(hide).not.toHaveBeenCalled();

    await act(async () => mockLaunch.setState({ ready: true }));
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
    expect(screen.getByTestId('web-tab-bar')).toBeTruthy();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('opens with the system font when a font fails to load', async () => {
    mockLaunch.setState({ fonts: [false, new Error('font failed')], ready: true });
    await renderRouter(files(), { initialUrl: '/' });
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('after 8 seconds hides the splash for a launch screen, never an onboarding step, until the start-up is done', async () => {
    jest.useFakeTimers();
    // Nothing restored yet: settings and session still loading.
    useSettingsStore.setState({ language: null, hydrated: false });
    useSessionStore.setState({ status: 'unknown', userId: null, welcomeSeen: false, profileComplete: false, permissionsSeen: false, hydrated: false });
    await renderRouter(files(), { initialUrl: '/' });
    await act(async () => {
      jest.advanceTimersByTime(7_999);
    });
    expect(hide).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(hide).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('launch-screen')).toBeTruthy();
    for (const step of ONBOARDING_ROUTES) expect(screen.queryByText(`screen:${step}`)).toBeNull();
    expect(screen.queryByText('screen:tabs/index')).toBeNull();

    // The start-up finishes: a returning user goes straight to the app.
    await act(async () => {
      restoreReturningUser();
      mockLaunch.setState({ ready: true });
    });
    expect(await screen.findByText('screen:tabs/index')).toBeTruthy();
    expect(screen.queryByTestId('launch-screen')).toBeNull();
    expect(screen.queryByText('screen:language')).toBeNull();
  });

  it('after 8 seconds opens with the system font when only the fonts are late', async () => {
    jest.useFakeTimers();
    mockLaunch.setState({ fonts: [false, null], ready: true });
    await renderRouter(files(), { initialUrl: '/' });
    expect(screen.queryByText('screen:tabs/index')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(8_000);
    });
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('waits for the session to be known even when the start-up reports ready', async () => {
    useSessionStore.setState({ status: 'unknown' });
    mockLaunch.setState({ fonts: [true, null], ready: true });
    await renderRouter(files(), { initialUrl: '/' });
    expect(hide).not.toHaveBeenCalled();
    expect(screen.queryByText('screen:phone')).toBeNull();

    await act(async () => useSessionStore.setState({ status: 'signedIn' }));
    expect(await screen.findByText('screen:tabs/index')).toBeTruthy();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('keeps the splash and reloads when the session started in the other direction than the language', async () => {
    jest.useFakeTimers();
    // An Arabic phone whose last session was laid out right to left; the stored language is English.
    mockSession.rtl = true;
    mockLaunch.setState({ fonts: [true, null], ready: true });
    await renderRouter(files(), { initialUrl: '/' });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(hide).not.toHaveBeenCalled();
    expect(screen.queryByText('screen:tabs/index')).toBeNull();
  });

  it('offers to start again when the start-up is very slow', async () => {
    jest.useFakeTimers();
    await renderRouter(files(), { initialUrl: '/' });
    await act(async () => {
      jest.advanceTimersByTime(8_000);
    });
    expect(screen.queryByText('Try again')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(12_000);
    });
    expect(screen.getByText('Axiaway is taking longer than usual to open.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
