/**
 * Redirect-only routes: `(onboarding)/index` (to the current step) and `+not-found` (home).
 */
import { Redirect, useRouter } from 'expo-router';
import { useEffect } from 'react';

import { onboardingHref, useOnboardingStep } from './onboarding';

/** `(onboarding)/index`: opens the step the user is on (language → welcome → phone → profile → permissions). */
export function OnboardingRedirect() {
  const step = useOnboardingStep();
  const router = useRouter();
  // Not `<Redirect>`: it waits for the screen to be focused, and a screen that replaces a blocked
  // route at launch (a deep link while signed out) is never focused (expo-router 58.1).
  useEffect(() => {
    if (step) router.replace(onboardingHref(step));
  }, [router, step]);
  // Finished users never stay here: the root guard has already switched to the tabs.
  return null;
}

/** Unknown addresses go home; the root guards then pick the Drive tab or the current onboarding step. */
export function NotFoundRedirect() {
  return <Redirect href="/" />;
}
