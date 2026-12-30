/**
 * The web tab bar: four tabs in order, the selected one marked for assistive tech, presses that go
 * through the navigator's `tabPress` event, and the Inbox unread badge.
 */
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { i18n } from '@/i18n';
import { useSettingsStore } from '@/stores/settings-store';

import { WebTabBar } from './web-tab-bar';

const mockUnread = { count: 0 };
jest.mock('@/services/queries', () => ({
  useUnreadCount: () => mockUnread.count,
  useRealtimeSync: () => undefined,
}));

const ROUTES = [
  { key: 'index-k', name: 'index' },
  { key: 'rides-k', name: 'rides' },
  { key: 'inbox-k', name: 'inbox' },
  { key: 'profile-k', name: 'profile' },
];

function makeProps(index = 0, defaultPrevented = false) {
  const emit = jest.fn(() => ({ defaultPrevented }));
  const navigateToTab = jest.fn();
  const props = {
    state: { index, routes: ROUTES },
    descriptors: {},
    emitter: { emit },
    navigateToTab,
    insets: { top: 0, bottom: 0, left: 0, right: 0 },
  } as unknown as BottomTabBarProps;
  return { props, emit, navigateToTab };
}

beforeEach(async () => {
  mockUnread.count = 0;
  useSettingsStore.setState({ language: 'en', digits: 'auto' });
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

describe('WebTabBar', () => {
  it('shows the four tabs in order, with the current one selected', async () => {
    const { props } = makeProps(1);
    await render(<WebTabBar {...props} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(['Drive', 'Rides', 'Inbox', 'Profile']);
    const selected = screen.getAllByRole('tab', { selected: true });
    expect(selected.map((tab) => tab.props.accessibilityLabel)).toEqual(['Rides']);
    expect(screen.getByTestId('web-tab-bar').props.accessibilityRole).toBe('tablist');
  });

  it('switches tab through the navigator event', async () => {
    const { props, emit, navigateToTab } = makeProps(0);
    await render(<WebTabBar {...props} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Inbox' }));
    expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'inbox-k', canPreventDefault: true });
    expect(navigateToTab).toHaveBeenCalledWith('inbox-k');
  });

  it('does not navigate again when the current tab is pressed, or when a screen prevents it', async () => {
    const current = makeProps(2);
    await render(<WebTabBar {...current.props} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Inbox' }));
    expect(current.emit).toHaveBeenCalledTimes(1);
    expect(current.navigateToTab).not.toHaveBeenCalled();

    const prevented = makeProps(0, true);
    await render(<WebTabBar {...prevented.props} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
    expect(prevented.navigateToTab).not.toHaveBeenCalled();
  });

  it('shows the unread count on Inbox', async () => {
    mockUnread.count = 3;
    const { props } = makeProps(0);
    await render(<WebTabBar {...props} />);
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inbox, 3 unread' })).toBeTruthy();
  });

  it('hides the badge when everything is read', async () => {
    const { props } = makeProps(0);
    await render(<WebTabBar {...props} />);
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Inbox' })).toBeTruthy();
  });

  it('speaks Arabic with Arabic-Indic digits', async () => {
    mockUnread.count = 12;
    useSettingsStore.setState({ language: 'ar' });
    await act(async () => {
      await i18n.changeLanguage('ar');
    });
    const { props } = makeProps(0);
    await render(<WebTabBar {...props} />);
    expect(screen.getByText('١٢')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.queryByText('Drive')).toBeNull();
  });
});
