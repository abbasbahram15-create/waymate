/**
 * Connection state for the query cache. On the web TanStack listens to the browser's online/offline events;
 * on phones nothing reports it unless we wire it, so without this the app always believes it is online:
 * queries keep retrying through a shutdown and nothing refetches when the signal returns.
 */
import { onlineManager } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { Platform } from 'react-native';

/** Online means connected and not known to be cut off from the internet (null = not yet known counts as online). */
export function isNetworkOnline(state: Pick<Network.NetworkState, 'isConnected' | 'isInternetReachable'>): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false;
}

let wired = false;

/** Idempotent. Call once before the first render. */
export function wireOnlineManager(): void {
  if (wired || Platform.OS === 'web') return;
  wired = true;
  onlineManager.setEventListener((setOnline) => {
    let active = true;
    Network.getNetworkStateAsync()
      .then((state) => {
        if (active) setOnline(isNetworkOnline(state));
      })
      .catch(() => undefined);
    const subscription = Network.addNetworkStateListener((state) => setOnline(isNetworkOnline(state)));
    return () => {
      active = false;
      subscription.remove();
    };
  });
}
