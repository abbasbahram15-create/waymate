/**
 * Test helpers for the query hooks (not used by the app).
 *
 * Query and mutation caches never schedule garbage collection here (`gcTime: Infinity`): a pending GC
 * timer (5 min by default for mutations) would keep Jest from exiting. `clearTestClients()` empties
 * every client made since the last call; run it in `afterEach`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const clients: QueryClient[] = [];

export function createTestClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  clients.push(client);
  return client;
}

/** A fresh client and the provider wrapper for `renderHook(..., { wrapper })`. */
export function queryWrapper(client: QueryClient = createTestClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

export function clearTestClients(): void {
  for (const client of clients.splice(0)) client.clear();
}
