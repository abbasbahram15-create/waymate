/**
 * Device / simulated position. CONTRACT FILE (docs/ARCHITECTURE.md §4).
 *
 * Effective position = simulated (demo drive) ?? GPS ?? last known (saved) ?? default (Baghdad).
 * Selectors return stored objects (stable references), so `useLocationStore(selectEffectiveFix)` is safe.
 * Avoid subscribing big trees to the position: it changes every second while navigating.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { DEFAULT_CENTER } from '@/config/app';
import type { LatLng } from '@/services/types';

export type LocationPermission = 'undetermined' | 'granted' | 'denied';
export type FixSource = 'gps' | 'simulated' | 'last-known' | 'default';

export interface Fix {
  coords: LatLng;
  /** Degrees clockwise from north. */
  heading?: number;
  speedKmh?: number;
  accuracyM?: number;
  /** ms since epoch */
  timestamp: number;
  source: FixSource;
}

export type FixInput = Omit<Fix, 'source'>;

export interface LocationState {
  permission: LocationPermission;
  gps: Fix | null;
  simulated: Fix | null;
  lastKnown: Fix | null;
  setPermission(permission: LocationPermission): void;
  setGps(fix: FixInput | null): void;
  /** Demo drive: overrides GPS until cleared with null. */
  setSimulated(fix: FixInput | null): void;
  /** Loads the saved last-known position (call once at startup). */
  loadLastKnown(): Promise<void>;
  /** Forgets the saved last-known position (memory and storage): used when deleting the account or signing out. */
  clearLastKnown(): Promise<void>;
}

export const DEFAULT_FIX: Fix = { coords: DEFAULT_CENTER, timestamp: 0, source: 'default' };

const LAST_KNOWN_KEY = 'axiaway.lastKnownLocation';
/** Save the last-known position only after moving this far (avoids a storage write per GPS tick). */
const SAVE_DISTANCE_DEG = 0.005; // ~500 m

export const useLocationStore = create<LocationState>()((set, get) => ({
  permission: 'undetermined',
  gps: null,
  simulated: null,
  lastKnown: null,
  setPermission: (permission) => set({ permission }),
  setGps: (fix) => {
    if (!fix) {
      set({ gps: null });
      return;
    }
    const gps: Fix = { ...fix, source: 'gps' };
    const prev = get().lastKnown;
    const moved =
      !prev ||
      Math.abs(prev.coords.latitude - fix.coords.latitude) > SAVE_DISTANCE_DEG ||
      Math.abs(prev.coords.longitude - fix.coords.longitude) > SAVE_DISTANCE_DEG;
    if (moved) {
      const lastKnown: Fix = { coords: fix.coords, timestamp: fix.timestamp, source: 'last-known' };
      set({ gps, lastKnown });
      AsyncStorage.setItem(LAST_KNOWN_KEY, JSON.stringify(lastKnown.coords)).catch(() => undefined);
    } else {
      set({ gps });
    }
  },
  setSimulated: (fix) => set({ simulated: fix ? { ...fix, source: 'simulated' } : null }),
  loadLastKnown: async () => {
    try {
      const raw = await AsyncStorage.getItem(LAST_KNOWN_KEY);
      if (!raw || get().lastKnown) return;
      const coords = JSON.parse(raw) as LatLng;
      if (typeof coords?.latitude === 'number' && typeof coords?.longitude === 'number') {
        set({ lastKnown: { coords, timestamp: 0, source: 'last-known' } });
      }
    } catch {
      // Corrupt value: ignore, the default centre is used.
    }
  },
  clearLastKnown: async () => {
    set({ lastKnown: null });
    try {
      await AsyncStorage.removeItem(LAST_KNOWN_KEY);
    } catch {
      // Storage unavailable: nothing was saved anyway.
    }
  },
}));

export function selectEffectiveFix(s: LocationState): Fix {
  return s.simulated ?? s.gps ?? s.lastKnown ?? DEFAULT_FIX;
}

/** Re-renders on every position change: use in small components only. */
export function useEffectiveFix(): Fix {
  return useLocationStore(selectEffectiveFix);
}
