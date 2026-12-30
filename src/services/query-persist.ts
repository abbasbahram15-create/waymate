/**
 * Offline start-up: the query cache is saved to AsyncStorage so a cold start during an internet shutdown
 * still shows bookings, chats, trips, saved places and the last road reports (with the offline notice).
 *
 * Privacy: only an allow-list of scopes is written. The profile (`me`, which carries the phone number),
 * the blocked list, search results, routes and the driver's own documents are never saved. The saved copy
 * is deleted at sign-out, account deletion and session expiry (see query-client.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { Query } from '@tanstack/react-query';
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client';

import { APP_VERSION } from '@/config/app';

export const PERSIST_MAX_AGE_MS = 24 * 60 * 60_000;

/** Scopes (first key part) saved as they are. */
const PERSISTED_SCOPES = new Set(['bookings', 'trip', 'chat', 'reports']);

export function shouldPersistQuery(query: Pick<Query, 'queryKey' | 'state'>): boolean {
  if (query.state.status !== 'success') return false;
  const [scope, second] = query.queryKey;
  if (PERSISTED_SCOPES.has(String(scope))) return true;
  // Saved places only: `['places']`, never searches or reverse geocoding.
  return scope === 'places' && second === undefined;
}

export const queryPersister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'axiaway.query-cache', throttleTime: 2000 });

export const persistOptions: PersistQueryClientProviderProps['persistOptions'] = {
  persister: queryPersister,
  maxAge: PERSIST_MAX_AGE_MS,
  buster: APP_VERSION,
  dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery },
};

export async function clearPersistedCache(): Promise<void> {
  await queryPersister.removeClient();
}
