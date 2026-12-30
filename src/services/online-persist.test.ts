import { isNetworkOnline } from './online';
import { queryClient } from './query-client';
import { shouldPersistQuery } from './query-persist';
import { useSessionStore } from '@/stores/session-store';

const q = (queryKey: unknown[], status: 'success' | 'error' | 'pending' = 'success') => ({ queryKey, state: { status } }) as unknown as Parameters<typeof shouldPersistQuery>[0];

describe('isNetworkOnline', () => {
  it('is offline when disconnected or the internet is known unreachable', () => {
    expect(isNetworkOnline({ isConnected: false, isInternetReachable: false })).toBe(false);
    expect(isNetworkOnline({ isConnected: true, isInternetReachable: false })).toBe(false);
    expect(isNetworkOnline({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(isNetworkOnline({ isConnected: true, isInternetReachable: undefined })).toBe(true);
  });
});

describe('shouldPersistQuery', () => {
  it('saves the allow-listed scopes only', () => {
    expect(shouldPersistQuery(q(['bookings', 'mine']))).toBe(true);
    expect(shouldPersistQuery(q(['chat', 'threads']))).toBe(true);
    expect(shouldPersistQuery(q(['places']))).toBe(true);
    expect(shouldPersistQuery(q(['me']))).toBe(false);
    expect(shouldPersistQuery(q(['blocked']))).toBe(false);
    expect(shouldPersistQuery(q(['places', 'search', 'en', 'x']))).toBe(false);
    expect(shouldPersistQuery(q(['bookings', 'mine'], 'error'))).toBe(false);
  });
});

describe('session end wipes the cache', () => {
  it('clears cached data when the session leaves signedIn', () => {
    useSessionStore.setState({ status: 'signedIn', userId: 'u1' });
    queryClient.setQueryData(['me'], { phone: '+9647701234567' });
    useSessionStore.getState().setSignedOut();
    expect(queryClient.getQueryData(['me'])).toBeUndefined();
  });
});
