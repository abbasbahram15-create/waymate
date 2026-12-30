/**
 * User settings, persisted on the device. CONTRACT FILE (docs/ARCHITECTURE.md §4).
 * Read with selectors: `const theme = useSettingsStore((s) => s.theme)`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { LanguageCode, Place, PresenceVisibility } from '@/services/types';

export type ThemePreference = 'system' | 'light' | 'dark';
/** `auto` = Arabic-Indic digits for ar/ckb, Western for en. */
export type DigitsPreference = 'auto' | 'arab' | 'latn';
/** visible = shown to nearby users; anonymous = shown without profile; ghost = not shared at all. */
export type Visibility = PresenceVisibility;

export interface MapSettings {
  showTraffic: boolean;
  showReports: boolean;
  showNearby: boolean;
  vibrateBeforeTurns: boolean;
  keepScreenOn: boolean;
}

export interface PrivacySettings {
  visibility: Visibility;
  /** Drivers: show my approximate home/work area to riders. */
  shareDriverArea: boolean;
}

export interface NotificationSettings {
  rideReminders: boolean;
  chatMessages: boolean;
  reportConfirmations: boolean;
}

export interface SettingsValues {
  /** null until the user picks a language on the first screen. */
  language: LanguageCode | null;
  theme: ThemePreference;
  digits: DigitsPreference;
  map: MapSettings;
  privacy: PrivacySettings;
  notifications: NotificationSettings;
  /** Newest first, at most MAX_RECENT_SEARCHES. */
  recentSearches: Place[];
}

export interface SettingsState extends SettingsValues {
  /** True once the persisted values were loaded. */
  hydrated: boolean;
  setLanguage(language: LanguageCode): void;
  setTheme(theme: ThemePreference): void;
  setDigits(digits: DigitsPreference): void;
  setMap(patch: Partial<MapSettings>): void;
  setPrivacy(patch: Partial<PrivacySettings>): void;
  setNotifications(patch: Partial<NotificationSettings>): void;
  addRecentSearch(place: Place): void;
  removeRecentSearch(placeId: string): void;
  clearRecentSearches(): void;
  /** Back to defaults (language included). Used by "delete account" and demo reset. */
  reset(): void;
}

export const MAX_RECENT_SEARCHES = 10;

export const DEFAULT_SETTINGS: SettingsValues = {
  language: null,
  theme: 'system',
  digits: 'auto',
  map: {
    showTraffic: true,
    showReports: true,
    showNearby: true,
    vibrateBeforeTurns: true,
    keepScreenOn: true,
  },
  privacy: {
    visibility: 'visible',
    shareDriverArea: true,
  },
  notifications: {
    rideReminders: true,
    chatMessages: true,
    reportConfirmations: true,
  },
  recentSearches: [],
};

/** Two places are "the same" for the recents list when ids match or they are within ~30 m. */
function samePlace(a: Place, b: Place): boolean {
  if (a.id === b.id) return true;
  const dLat = Math.abs(a.location.latitude - b.location.latitude);
  const dLng = Math.abs(a.location.longitude - b.location.longitude);
  return dLat < 0.0003 && dLng < 0.0003 && a.name === b.name;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      setLanguage: (language) => set({ language }),
      setTheme: (theme) => set({ theme }),
      setDigits: (digits) => set({ digits }),
      setMap: (patch) => set((s) => ({ map: { ...s.map, ...patch } })),
      setPrivacy: (patch) => set((s) => ({ privacy: { ...s.privacy, ...patch } })),
      setNotifications: (patch) => set((s) => ({ notifications: { ...s.notifications, ...patch } })),
      addRecentSearch: (place) =>
        set((s) => ({
          recentSearches: [{ ...place, kind: 'recent' as const }, ...s.recentSearches.filter((p) => !samePlace(p, place))].slice(
            0,
            MAX_RECENT_SEARCHES,
          ),
        })),
      removeRecentSearch: (placeId) => set((s) => ({ recentSearches: s.recentSearches.filter((p) => p.id !== placeId) })),
      clearRecentSearches: () => set({ recentSearches: [] }),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: 'axiaway.settings',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s): SettingsValues => ({
        language: s.language,
        theme: s.theme,
        digits: s.digits,
        map: s.map,
        privacy: s.privacy,
        notifications: s.notifications,
        recentSearches: s.recentSearches,
      }),
      // Nested objects are merged so settings added in later versions get their defaults.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsValues>;
        return {
          ...current,
          ...p,
          map: { ...current.map, ...p.map },
          privacy: { ...current.privacy, ...p.privacy },
          notifications: { ...current.notifications, ...p.notifications },
        };
      },
      onRehydrateStorage: () => () => {
        useSettingsStore.setState({ hydrated: true });
      },
    },
  ),
);
