/**
 * The real shell layouts together: the root stack with the onboarding layout and the web tabs layout
 * (`(tabs)/_layout.web.tsx`, the JavaScript tabs with `WebTabBar`). Screens are stand-ins.
 */
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';

import OnboardingLayout from '@/app/(onboarding)/_layout';
import WebTabsLayout from '@/app/(tabs)/_layout.web';
import { i18n } from '@/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

import { NotFoundRedirect, OnboardingRedirect } from './onboarding-redirect';
import { APP_ROUTES, DEV_ROUTES, ONBOARDING_ROUTES, ROOT_STACK_SETTINGS, RootStack, TAB_ROUTES } from './root-stack';

const mockUnread = { count: 0 };
jest.mock('@/services/queries', () => ({
  useUnreadCount: () => mockUnread.count,
  useRealtimeSync: () => undefined,
}));

function screenText(label: string) {
  return function MockScreen() {
    return <Text>{`screen:${label}`}</Text>;
  };
}

function shellFiles() {
  const files: Record<string, unknown> = {
    _layout: { default: RootStack, unstable_settings: ROOT_STACK_SETTINGS },
    '+not-found': NotFoundRedirect,
    '(onboarding)/_layout': OnboardingLayout,
    '(onboarding)/index': OnboardingRedirect,
    '(tabs)/_layout': WebTabsLayout,
  };
  for (const name of TAB_ROUTES) files[`(tabs)/${name}`] = screenText(`tabs/${name}`);
  for (const name of ONBOARDING_ROUTES) files[`(onboarding)/${name}`] = screenText(name);
  for (const route of APP_ROUTES) files[route.name] = screenText(route.name);
  for (const name of DEV_ROUTES) files[name] = screenText(name);
  return files as Parameters<typeof renderRouter>[0];
}

function signInDone() {
  useSettingsStore.setState({ language: 'en', digits: 'auto' });
  useSessionStore.setState({
    status: 'signedIn',
    userId: 'demo-me',
    welcomeSeen: true,
    profileComplete: true,
    permissionsSeen: true,
    driverMode: false,
  });
}

beforeEach(async () => {
  mockUnread.count = 0;
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

describe('app shell', () => {
  it('opens the language step on a first launch', async () => {
    useSettingsStore.setState({ language: null });
    useSessionStore.setState({ status: 'signedOut', userId: null, welcomeSeen: false, profileComplete: false, permissionsSeen: false });
    await renderRouter(shellFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/language');
    expect(screen.getByText('screen:language')).toBeTruthy();
    expect(screen.queryByTestId('web-tab-bar')).toBeNull();
  });

  it('shows the four tabs and switches between them', async () => {
    signInDone();
    await renderRouter(shellFiles(), { initialUrl: '/' });
    expect(screen).toHavePathname('/');
    expect(screen.getByText('screen:tabs/index')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Drive', 'Rides', 'Inbox', 'Profile']);

    await fireEvent.press(screen.getByRole('tab', { name: 'Rides' }));
    expect(screen).toHavePathname('/rides');
    expect(screen.getByText('screen:tabs/rides')).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
    expect(screen).toHavePathname('/profile');
    expect(screen.getByRole('tab', { name: 'Profile', selected: true })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Drive', selected: false })).toBeTruthy();
  });

  it('opens a tab from its address', async () => {
    signInDone();
    await renderRouter(shellFiles(), { initialUrl: '/inbox' });
    expect(screen.getByText('screen:tabs/inbox')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inbox', selected: true })).toBeTruthy();
  });

  it('shows the unread count on the Inbox tab', async () => {
    signInDone();
    mockUnread.count = 4;
    await renderRouter(shellFiles(), { initialUrl: '/' });
    expect(screen.getByRole('tab', { name: 'Inbox, 4 unread' })).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
  });
});
