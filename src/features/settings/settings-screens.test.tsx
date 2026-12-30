/** Settings persist exactly to the settings store, and the SOS card places tel: calls. */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DialogProvider, ToastProvider } from '@/components/ui';
import { i18n } from '@/i18n';
import { clearTestClients, createTestClient } from '@/services/queries/testing';
import { DEFAULT_SETTINGS, useSettingsStore } from '@/stores/settings-store';

import { SafetyScreen } from '../safety/safety-screen';
import { GuidanceScreen } from './guidance-screen';
import { NotificationsScreen } from './notifications-screen';
import { PrivacyScreen } from './privacy-screen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => false },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => false }),
  useCanGoBack: () => false,
  useIsFocused: () => true,
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('../safety/trusted-contacts', () => ({
  MAX_TRUSTED_CONTACTS: 5,
  loadTrustedContacts: jest.fn(async () => []),
}));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

function wrap(children: ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={createTestClient()}>
        <ToastProvider>
          <DialogProvider>{children}</DialogProvider>
        </ToastProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

beforeEach(async () => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS, language: 'en' });
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});
afterEach(() => clearTestClients());

describe('settings screens', () => {
  it('the guidance switches write the map settings', async () => {
    await render(wrap(<GuidanceScreen />));
    await fireEvent.press(screen.getByRole('switch', { name: /Vibrate before turns/ }));
    expect(useSettingsStore.getState().map.vibrateBeforeTurns).toBe(false);
    await fireEvent.press(screen.getByRole('switch', { name: /^Traffic/ }));
    expect(useSettingsStore.getState().map.showTraffic).toBe(false);
    expect(useSettingsStore.getState().map.keepScreenOn).toBe(true);
  });

  it('the privacy choices write visibility and driver area', async () => {
    await render(wrap(<PrivacyScreen />));
    await fireEvent.press(screen.getByRole('radio', { name: /Ghost/ }));
    expect(useSettingsStore.getState().privacy.visibility).toBe('ghost');
    await fireEvent.press(screen.getByRole('switch', { name: /Share my area as a driver/ }));
    expect(useSettingsStore.getState().privacy.shareDriverArea).toBe(false);
  });

  it('the notification switches write the notification settings', async () => {
    await render(wrap(<NotificationsScreen />));
    await fireEvent.press(screen.getByRole('switch', { name: /Chat messages/ }));
    expect(useSettingsStore.getState().notifications).toEqual({ rideReminders: true, chatMessages: false, reportConfirmations: true });
  });
});

describe('SafetyScreen', () => {
  it('calls the primary number with a tel: link and switches region to Kurdistan', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(wrap(<SafetyScreen />));
    await fireEvent.press(screen.getByTestId('sos-primary'));
    expect(open).toHaveBeenLastCalledWith('tel:911');
    await fireEvent.press(screen.getByRole('tab', { name: /Kurdistan/ }));
    await fireEvent.press(screen.getByTestId('sos-primary'));
    expect(open).toHaveBeenLastCalledWith('tel:104');
    open.mockRestore();
  });
});
