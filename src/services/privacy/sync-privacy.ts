/**
 * Tells the server my privacy choices (Settings → Privacy): visible / anonymous / ghost, and whether riders
 * may see my approximate driver area. The device keeps the choice; the server applies it to what others
 * see (people nearby, driver search). Sent once each time I am signed in with loaded settings, and again
 * whenever the choice changes. A failed send is retried after a while, and on the next change.
 */
import { useEffect } from 'react';

import { services } from '@/services';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { logger } from '@/utils/logger';

import { isServiceError } from '../contracts';
import type { UpdateMeInput } from '../types';

/** Wait before sending again after a failure. */
export const PRIVACY_RETRY_MS = 60_000;

interface Wanted {
  key: string;
  patch: Pick<UpdateMeInput, 'visibility' | 'shareDriverArea'>;
}

function wanted(): Wanted | null {
  const session = useSessionStore.getState();
  const settings = useSettingsStore.getState();
  if (session.status !== 'signedIn' || !session.userId || !settings.hydrated) return null;
  const { visibility, shareDriverArea } = settings.privacy;
  return { key: `${session.userId}|${visibility}|${String(shareDriverArea)}`, patch: { visibility, shareDriverArea } };
}

/** Starts syncing; returns the stop function. */
export function startPrivacySync(retryMs: number = PRIVACY_RETRY_MS): () => void {
  /** What the server last accepted (user and values). */
  let saved: string | null = null;
  let sending = false;
  let again = false;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const sync = async (): Promise<void> => {
    if (stopped) return;
    if (sending) {
      again = true;
      return;
    }
    const want = wanted();
    if (!want || want.key === saved) return;
    if (retry) clearTimeout(retry);
    retry = undefined;
    sending = true;
    try {
      await services.profile.updateMe(want.patch);
      saved = want.key;
    } catch (e) {
      if (!isServiceError(e) || (e.code !== 'network' && e.code !== 'unauthorized')) logger.warn('could not save privacy settings', e);
      if (!stopped) retry = setTimeout(() => void sync(), retryMs);
    } finally {
      sending = false;
      if (again) {
        again = false;
        void sync();
      }
    }
  };

  const stopSettings = useSettingsStore.subscribe((state, previous) => {
    if (state.privacy !== previous.privacy || state.hydrated !== previous.hydrated) void sync();
  });
  const stopSession = useSessionStore.subscribe((state, previous) => {
    if (state.status !== previous.status || state.userId !== previous.userId) void sync();
  });
  void sync();

  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    stopSettings();
    stopSession();
  };
}

/** Mounted once, next to the realtime sync. */
export function usePrivacySync(): void {
  useEffect(() => startPrivacySync(), []);
}
