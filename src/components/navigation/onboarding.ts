/**
 * Where a user is in onboarding, for the root guards and the `(onboarding)` index redirect.
 * The order of the steps lives in `nextOnboardingStep` (session store contract).
 */
import type { Href } from 'expo-router';

import { nextOnboardingStep, useSessionStore, type OnboardingStep } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

const STEP_HREF: Record<OnboardingStep, Href> = {
  language: '/language',
  welcome: '/welcome',
  phone: '/phone',
  'profile-setup': '/profile-setup',
  permissions: '/permissions',
};

/** The route of an onboarding step (`verify` is reached from `phone`, never directly). */
export function onboardingHref(step: OnboardingStep): Href {
  return STEP_HREF[step];
}

/**
 * False until both stores are loaded and the start-up has restored the session. Until then nobody
 * knows whether to show onboarding or the app, so the guards must not run (a returning user would
 * briefly land on the language or phone screen).
 */
export function useOnboardingDecided(): boolean {
  const settingsLoaded = useSettingsStore((s) => s.hydrated);
  const sessionLoaded = useSessionStore((s) => s.hydrated);
  const status = useSessionStore((s) => s.status);
  return settingsLoaded && sessionLoaded && status !== 'unknown';
}

/** The onboarding step to show now, or null once onboarding is complete. Re-renders when it changes. */
export function useOnboardingStep(): OnboardingStep | null {
  const language = useSettingsStore((s) => s.language);
  const status = useSessionStore((s) => s.status);
  const welcomeSeen = useSessionStore((s) => s.welcomeSeen);
  const profileComplete = useSessionStore((s) => s.profileComplete);
  const permissionsSeen = useSessionStore((s) => s.permissionsSeen);
  return nextOnboardingStep({ status, welcomeSeen, profileComplete, permissionsSeen }, language);
}
