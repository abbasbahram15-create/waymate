/**
 * The app shell's routing rules (docs/ARCHITECTURE.md §2): onboarding vs signed-in guards, the onboarding
 * index redirect, dev pages in demo builds, unknown URLs, and that every route file is declared in the
 * root stack (undeclared routes would skip the guards).
 */
import fs from 'node:fs';
import path from 'node:path';

import { Slot, Stack } from 'expo-router';
import { act, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { useSessionStore, type SessionFlags, type SessionStatus } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import type { LanguageCode } from '@/services/types';

import { NotFoundRedirect, OnboardingRedirect } from './onboarding-redirect';
import { onboardingHref } from './onboarding';
import { APP_ROUTES, DEV_ROUTES, ONBOARDING_ROUTES, ROOT_STACK_SETTINGS, RootStack, TAB_ROUTES } from './root-stack';

function screenText(label: string) {
  return function MockScreen() {
    return <Text>{`screen:${label}`}</Text>;
  };
}

/** The real route tree of src/app, with stand-in screens (owners render their features there). */
function appFiles() {
  const files: Record<string, unknown> = {
    _layout: { default: RootStack, unstable_settings: ROOT_STACK_SETTINGS },
    '+not-found': NotFoundRedirect,
    '(onboarding)/_layout': function OnboardingLayout() {
      return <Stack screenOptions={{ headerShown: false }} />;
    },
    '(onboarding)/index': OnboardingRedirect,
    '(tabs)/_layout': function TabsLayout() {
      return <Slot />;
    },
  };
  for (const name of TAB_ROUTES) files[`(tabs)/${name}`] = screenText(`tabs/${name}`);
  for (const name of ONBOARDING_ROUTES) files[`(onboarding)/${name}`] = screenText(name);
  for (const route of APP_ROUTES) files[route.name] = screenText(route.name);
  for (const name of DEV_ROUTES) files[name] = screenText(name);
  return files as Parameters<typeof renderRouter>[0];
}

interface SetupState extends Partial<SessionFlags> {
  language?: LanguageCode | null;
  status?: SessionStatus;
}

function setup({ language = null, status = 'signedOut', ...flags }: SetupState) {
  useSettingsStore.setState({ language });
  useSessionStore.setState({
    status,
    userId: status === 'signedIn' ? 'demo-me' : null,
    welcomeSeen: false,
    profileComplete: false,
    permissionsSeen: false,
    driverMode: false,
    ...flags,
  });
}

const DONE: SetupState = { language: 'en', status: 'signedIn', welcomeSeen: true, profileComplete: true, permissionsSeen: true };

describe('onboardingHref', () => {
  it('maps every onboarding step to its route', () => {
    expect(onboardingHref('language')).toBe('/language');
    expect(onboardingHref('welcome')).toBe('/welcome');
    expect(onboardingHref('phone')).toBe('/phone');
    expect(onboardingHref('profile-setup')).toBe('/profile-setup');
    expect(onboardingHref('permissions')).toBe('/permissions');
  });
});

describe('root stack guards', () => {
  it('sends a first launch to the language screen', async () => {
    setup({});
    await renderRouter(appFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/language');
    expect(screen.getByText('screen:language')).toBeTruthy();
  });

  it('resumes onboarding at the sign-in step', async () => {
    setup({ language: 'ar', welcomeSeen: true });
    await renderRouter(appFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/phone');
  });

  it('resumes onboarding at profile setup once signed in', async () => {
    setup({ language: 'ckb', status: 'signedIn', welcomeSeen: true });
    await renderRouter(appFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/profile-setup');
  });

  it('opens the Drive tab when onboarding is complete', async () => {
    setup(DONE);
    await renderRouter(appFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/');
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
  });

  it('keeps signed-out users out of stacked screens, even with a deep link', async () => {
    setup({ language: 'en' });
    await renderRouter(appFiles(), { initialUrl: '/bookings/b1' });
    expect(screen).toHavePathname('/welcome');
    expect(screen.queryByText('screen:bookings/[id]')).toBeNull();
  });

  it('keeps signed-out users out of the tabs', async () => {
    setup({ language: 'en', welcomeSeen: true });
    await renderRouter(appFiles(), { initialUrl: '/rides' });
    expect(screen).toHavePathname('/phone');
    expect(screen.queryByText('screen:tabs/rides')).toBeNull();
  });

  it('keeps finished users out of onboarding', async () => {
    setup(DONE);
    await renderRouter(appFiles(), { initialUrl: '/language' });
    expect(screen).toHavePathname('/');
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
  });

  it('opens deep links over the tabs, so Back stays in the app', async () => {
    setup(DONE);
    await renderRouter(appFiles(), { initialUrl: '/settings/privacy' });
    expect(screen).toHavePathname('/settings/privacy');
    expect(screen.getByText('screen:settings/privacy')).toBeTruthy();

    expect(testRouter.canGoBack()).toBe(true);
    await testRouter.back('/');
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
  });

  it('moves to the app when the last onboarding step is done', async () => {
    setup({ ...DONE, permissionsSeen: false });
    await renderRouter(appFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/permissions');

    await act(async () => useSessionStore.getState().markPermissionsSeen());
    expect(screen).toHavePathname('/');
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
    // Onboarding is gone from the history: Back cannot return to it.
    expect(testRouter.canGoBack()).toBe(false);
  });

  it('returns to onboarding after signing out, without the old screens behind', async () => {
    setup(DONE);
    await renderRouter(appFiles(), { initialUrl: '/profile' });
    await testRouter.push('/settings/account');

    await act(async () => useSessionStore.getState().setSignedOut());
    expect(screen).toHavePathname('/phone');
    expect(testRouter.canGoBack()).toBe(false);
  });

  it('keeps the dev pages reachable in demo builds, whatever the session', async () => {
    setup({});
    await renderRouter(appFiles(), { initialUrl: '/dev/kit' });
    expect(screen).toHavePathname('/dev/kit');
    expect(screen.getByText('screen:dev/kit')).toBeTruthy();
  });

  it('sends unknown addresses home', async () => {
    setup(DONE);
    await renderRouter(appFiles(), { initialUrl: '/no-such-page' });
    expect(screen).toHavePathname('/');
  });
});

/** Route files under src/app, as root-stack names (`drivers/[id]`, `settings/index`) or groups (`(tabs)`). */
function routeFilesOnDisk(): string[] {
  const appDir = path.join(__dirname, '..', '..', 'app');
  const names = new Set<string>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (/^\(.+\)$/.test(entry.name) && !prefix) names.add(entry.name);
        else walk(path.join(dir, entry.name), rel);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name) || /^[_+]/.test(entry.name)) continue;
      names.add(rel.replace(/(\.(web|native|ios|android))?\.tsx?$/, ''));
    }
  };
  walk(appDir, '');
  return [...names].sort();
}

/** Screens of a group folder (`(tabs)`, `(onboarding)`), without layouts and platform variants. */
function groupScreensOnDisk(group: string): string[] {
  const dir = path.join(__dirname, '..', '..', 'app', group);
  const names = fs
    .readdirSync(dir)
    .filter((file) => /\.tsx?$/.test(file) && !/^[_+]/.test(file))
    .map((file) => file.replace(/(\.(web|native|ios|android))?\.tsx?$/, ''));
  return [...new Set(names)].sort();
}

describe('route table', () => {
  it('has one tab screen per tab bar item, and the onboarding steps', () => {
    expect(groupScreensOnDisk('(tabs)')).toEqual([...TAB_ROUTES].sort());
    expect(groupScreensOnDisk('(onboarding)')).toEqual(['index', ...ONBOARDING_ROUTES].sort());
  });

  it('declares every route file of src/app in the root stack', () => {
    const declared = new Set<string>(['(tabs)', '(onboarding)', ...APP_ROUTES.map((r) => r.name), ...DEV_ROUTES]);
    const undeclared = routeFilesOnDisk().filter((name) => !declared.has(name));
    expect(undeclared).toEqual([]);
  });

  it('declares only routes that exist', () => {
    const onDisk = new Set(routeFilesOnDisk());
    const missing = [...APP_ROUTES.map((r) => r.name), ...DEV_ROUTES].filter((name) => !onDisk.has(name));
    expect(missing).toEqual([]);
  });

  it('uses the presentations of ARCHITECTURE §2', () => {
    const presentation = Object.fromEntries(APP_ROUTES.map((r) => [r.name, r.presentation]));
    expect(presentation).toMatchObject({
      search: 'modal',
      navigate: 'fullScreenModal',
      'drivers/[id]': 'push',
      'trips/[id]': 'push',
      'bookings/[id]': 'push',
      'book/[tripId]': 'modal',
      'driver/setup': 'modal',
      'driver/post-trip': 'modal',
      'driver/trips/[id]': 'push',
      'chat/[threadId]': 'push',
      'settings/index': 'push',
      'safety/index': 'push',
      'safety/contacts': 'push',
      'report-user': 'formSheet',
    });
  });
});
