import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { useSessionStore } from '@/stores/session-store';

import { isServiceError } from './contracts';
import { wireOnlineManager } from './online';
import { clearPersistedCache, PERSIST_MAX_AGE_MS } from './query-persist';

wireOnlineManager();

/** The server no longer accepts the session (expired or revoked): back to sign-in. */
function onError(error: unknown): void {
  if (isServiceError(error) && error.code === 'unauthorized' && useSessionStore.getState().status === 'signedIn') {
    useSessionStore.getState().setSignedOut();
  }
}

/** Shared TanStack Query client. Realtime events from `services.realtime` patch this cache (see ./queries/realtime-sync). */
export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Must be at least the persisted maxAge, or restored data is dropped right away.
      gcTime: PERSIST_MAX_AGE_MS,
      retry: (failureCount, error) => {
        if (isServiceError(error) && error.code !== 'network' && error.code !== 'unknown') return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: 'always',
    },
    mutations: { retry: false },
  },
});

/**
 * One place that wipes per-user data: whenever the session leaves `signedIn` (sign-out, account deletion,
 * an expired or revoked session) the cache and its saved copy go, so the next person on a shared phone
 * never sees the previous user's bookings, chats or profile.
 */
useSessionStore.subscribe((state, previous) => {
  if (previous.status === 'signedIn' && state.status !== 'signedIn') {
    queryClient.clear();
    void clearPersistedCache().catch(() => undefined);
  }
});
