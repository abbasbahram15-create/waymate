/**
 * Sign-in and onboarding state. CONTRACT FILE (docs/ARCHITECTURE.md §4).
 * The session token itself lives in SecureStore (auth service); this store only mirrors the status.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { ID, LanguageCode } from '@/services/types';

export type SessionStatus = 'unknown' | 'signedOut' | 'signedIn';

export interface SessionFlags {
  /** Saw the 3 welcome slides. Kept across sign-outs. */
  welcomeSeen: boolean;
  /** Signed-in user has a display name (profile setup finished). */
  profileComplete: boolean;
  /** Saw the permissions screen (whatever they answered). Kept across sign-outs. */
  permissionsSeen: boolean;
  /** Rides tab shows the driver side. Only meaningful when the user has a driver profile. */
  driverMode: boolean;
}

export interface SessionState extends SessionFlags {
  /** `unknown` until bootstrap restored the session. Not persisted. */
  status: SessionStatus;
  userId: ID | null;
  hydrated: boolean;
  setSignedIn(userId: ID, opts?: { profileComplete?: boolean }): void;
  /** Sign out: keeps welcome/permissions flags, clears user-specific flags. */
  setSignedOut(): void;
  markWelcomeSeen(): void;
  markProfileComplete(): void;
  markPermissionsSeen(): void;
  setDriverMode(on: boolean): void;
  /** Back to a first launch (account deleted / demo reset). */
  resetAll(): void;
}

const DEFAULT_FLAGS: SessionFlags = {
  welcomeSeen: false,
  profileComplete: false,
  permissionsSeen: false,
  driverMode: false,
};

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      ...DEFAULT_FLAGS,
      status: 'unknown',
      userId: null,
      hydrated: false,
      setSignedIn: (userId, opts) =>
        set((s) => ({
          status: 'signedIn',
          userId,
          profileComplete: opts?.profileComplete ?? s.profileComplete,
        })),
      setSignedOut: () => set({ status: 'signedOut', userId: null, profileComplete: false, driverMode: false }),
      markWelcomeSeen: () => set({ welcomeSeen: true }),
      markProfileComplete: () => set({ profileComplete: true }),
      markPermissionsSeen: () => set({ permissionsSeen: true }),
      setDriverMode: (on) => set({ driverMode: on }),
      resetAll: () => set({ ...DEFAULT_FLAGS, status: 'signedOut', userId: null }),
    }),
    {
      name: 'axiaway.session',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s): SessionFlags => ({
        welcomeSeen: s.welcomeSeen,
        profileComplete: s.profileComplete,
        permissionsSeen: s.permissionsSeen,
        driverMode: s.driverMode,
      }),
      onRehydrateStorage: () => () => {
        useSessionStore.setState({ hydrated: true });
      },
    },
  ),
);

export type OnboardingStep = 'language' | 'welcome' | 'phone' | 'profile-setup' | 'permissions';

type OnboardingInput = Pick<SessionState, 'status' | 'welcomeSeen' | 'profileComplete' | 'permissionsSeen'>;

/** The onboarding screen to show next, or null when onboarding is complete. (`verify` follows `phone` inside the flow.) */
export function nextOnboardingStep(session: OnboardingInput, language: LanguageCode | null): OnboardingStep | null {
  if (!language) return 'language';
  if (!session.welcomeSeen) return 'welcome';
  if (session.status !== 'signedIn') return 'phone';
  if (!session.profileComplete) return 'profile-setup';
  if (!session.permissionsSeen) return 'permissions';
  return null;
}

export function isOnboardingComplete(session: OnboardingInput, language: LanguageCode | null): boolean {
  return nextOnboardingStep(session, language) === null;
}
