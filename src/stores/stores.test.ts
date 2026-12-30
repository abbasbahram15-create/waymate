import { DEFAULT_CENTER } from '@/config/app';
import type { Place } from '@/services/types';

import { DEFAULT_FIX, selectEffectiveFix, useLocationStore } from './location-store';
import { isOnboardingComplete, nextOnboardingStep, useSessionStore } from './session-store';
import { MAX_RECENT_SEARCHES, useSettingsStore } from './settings-store';

const place = (id: string, lat = 33.3, lng = 44.4): Place => ({ id, name: `Place ${id}`, location: { latitude: lat, longitude: lng } });

describe('settings store', () => {
  beforeEach(() => useSettingsStore.getState().reset());

  it('keeps recent searches newest first, de-duplicated and capped', () => {
    const { addRecentSearch } = useSettingsStore.getState();
    for (let i = 0; i < 12; i++) addRecentSearch(place(String(i), 33 + i * 0.01, 44));
    addRecentSearch(place('3', 33.03, 44));
    const recents = useSettingsStore.getState().recentSearches;
    expect(recents).toHaveLength(MAX_RECENT_SEARCHES);
    expect(recents[0].id).toBe('3');
    expect(recents.filter((p) => p.id === '3')).toHaveLength(1);
    expect(recents[0].kind).toBe('recent');
  });

  it('patches nested settings without losing siblings', () => {
    useSettingsStore.getState().setMap({ showTraffic: false });
    expect(useSettingsStore.getState().map).toMatchObject({ showTraffic: false, showReports: true });
  });
});

describe('session store', () => {
  it('walks the onboarding steps in order', () => {
    const base = { status: 'signedOut' as const, welcomeSeen: false, profileComplete: false, permissionsSeen: false };
    expect(nextOnboardingStep(base, null)).toBe('language');
    expect(nextOnboardingStep(base, 'ar')).toBe('welcome');
    expect(nextOnboardingStep({ ...base, welcomeSeen: true }, 'ar')).toBe('phone');
    expect(nextOnboardingStep({ ...base, welcomeSeen: true, status: 'signedIn' }, 'ar')).toBe('profile-setup');
    expect(nextOnboardingStep({ ...base, welcomeSeen: true, status: 'signedIn', profileComplete: true }, 'ar')).toBe('permissions');
    expect(
      isOnboardingComplete({ status: 'signedIn', welcomeSeen: true, profileComplete: true, permissionsSeen: true }, 'ckb'),
    ).toBe(true);
  });

  it('sign out keeps device-level flags', () => {
    const s = useSessionStore.getState();
    s.markWelcomeSeen();
    s.setSignedIn('u1', { profileComplete: true });
    s.setDriverMode(true);
    useSessionStore.getState().setSignedOut();
    expect(useSessionStore.getState()).toMatchObject({ status: 'signedOut', userId: null, welcomeSeen: true, profileComplete: false, driverMode: false });
  });
});

describe('location store', () => {
  it('prefers simulated, then GPS, then last known, then Baghdad', () => {
    expect(selectEffectiveFix(useLocationStore.getState())).toBe(DEFAULT_FIX);
    expect(DEFAULT_FIX.coords).toEqual(DEFAULT_CENTER);
    useLocationStore.getState().setGps({ coords: { latitude: 36.19, longitude: 44.01 }, timestamp: 1 });
    expect(selectEffectiveFix(useLocationStore.getState()).source).toBe('gps');
    useLocationStore.getState().setSimulated({ coords: { latitude: 33.3, longitude: 44.4 }, timestamp: 2 });
    expect(selectEffectiveFix(useLocationStore.getState()).source).toBe('simulated');
    useLocationStore.getState().setSimulated(null);
    useLocationStore.getState().setGps(null);
    expect(selectEffectiveFix(useLocationStore.getState()).source).toBe('last-known');
  });

  it('returns a stable reference between unrelated updates', () => {
    const a = selectEffectiveFix(useLocationStore.getState());
    useLocationStore.getState().setPermission('granted');
    expect(selectEffectiveFix(useLocationStore.getState())).toBe(a);
  });
});
