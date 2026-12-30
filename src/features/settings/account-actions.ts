/** Sign out and delete account: what must be wiped so the app lands back on the first screen. */
import { services } from '@/services';
import { queryClient } from '@/services/query-client';
import { useLocationStore } from '@/stores/location-store';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

import { useOnboardingStore } from '../onboarding/onboarding-store';
import { clearTrustedContacts } from '../safety/trusted-contacts';

/** Permanently deletes the account, wipes everything stored on this device and returns to the language screen. */
export async function deleteAccountAndReset(): Promise<void> {
  await services.auth.deleteAccount();
  await clearTrustedContacts();
  await useLocationStore.getState().clearLastKnown();
  useSettingsStore.getState().reset();
  useSessionStore.getState().resetAll();
  useOnboardingStore.getState().reset();
  queryClient.clear();
}

/** Signs out; keeps language, theme and settings. The guards send the user to the phone screen. */
export async function signOutAndClear(): Promise<void> {
  try {
    await services.auth.signOut();
  } finally {
    await useLocationStore.getState().clearLastKnown();
    useSessionStore.getState().setSignedOut();
    useOnboardingStore.getState().reset();
    queryClient.clear();
  }
}
