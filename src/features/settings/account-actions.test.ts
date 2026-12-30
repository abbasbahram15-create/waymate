import { services } from '@/services';
import { queryClient } from '@/services/query-client';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useLocationStore } from '@/stores/location-store';
import { nextOnboardingStep, useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

import { deleteAccountAndReset, signOutAndClear } from './account-actions';

jest.mock('@/services', () => ({ services: { auth: { deleteAccount: jest.fn(async () => undefined), signOut: jest.fn(async () => undefined) } } }));
jest.mock('../safety/trusted-contacts', () => ({ clearTrustedContacts: jest.fn(async () => undefined) }));

function nextStep() {
  const s = useSessionStore.getState();
  return nextOnboardingStep(
    { status: s.status, welcomeSeen: s.welcomeSeen, profileComplete: s.profileComplete, permissionsSeen: s.permissionsSeen },
    useSettingsStore.getState().language,
  );
}

beforeEach(() => {
  useSettingsStore.setState({ language: 'ar', theme: 'dark' });
  useSessionStore.setState({ status: 'signedIn', userId: 'u1', welcomeSeen: true, profileComplete: true, permissionsSeen: true, driverMode: true });
  queryClient.setQueryData(['me'], { id: 'u1' });
});

describe('account actions', () => {
  it('deleting the account leaves the language screen as the next step', async () => {
    expect(nextStep()).toBeNull();
    await deleteAccountAndReset();
    expect(services.auth.deleteAccount).toHaveBeenCalledTimes(1);
    expect(nextStep()).toBe('language');
    expect(useSettingsStore.getState().theme).toBe('system');
    expect(queryClient.getQueryData(['me'])).toBeUndefined();
  });

  it('deleting the account and signing out forget the last known location', async () => {
    const lastKnown = { coords: { latitude: 33.3, longitude: 44.4 }, timestamp: 1, source: 'last-known' as const };
    useLocationStore.setState({ lastKnown });
    await AsyncStorage.setItem('axiaway.lastKnownLocation', JSON.stringify(lastKnown.coords));
    await deleteAccountAndReset();
    expect(useLocationStore.getState().lastKnown).toBeNull();
    expect(await AsyncStorage.getItem('axiaway.lastKnownLocation')).toBeNull();

    useLocationStore.setState({ lastKnown });
    await AsyncStorage.setItem('axiaway.lastKnownLocation', JSON.stringify(lastKnown.coords));
    await signOutAndClear();
    expect(useLocationStore.getState().lastKnown).toBeNull();
    expect(await AsyncStorage.getItem('axiaway.lastKnownLocation')).toBeNull();
  });

  it('signing out keeps language and settings and returns to the phone screen', async () => {
    await signOutAndClear();
    expect(nextStep()).toBe('phone');
    expect(useSettingsStore.getState().theme).toBe('dark');
    expect(queryClient.getQueryData(['me'])).toBeUndefined();
  });

  it('a failed server deletion keeps the user signed in', async () => {
    (services.auth.deleteAccount as jest.Mock).mockRejectedValueOnce(new Error('network'));
    await expect(deleteAccountAndReset()).rejects.toThrow();
    expect(useSessionStore.getState().status).toBe('signedIn');
    expect(useSettingsStore.getState().language).toBe('ar');
  });
});
