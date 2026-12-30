/** The Inbox tab badge: unread messages across my chats, never counting chats with people I blocked. */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as servicesModule from '@/services';
import { useSessionStore } from '@/stores/session-store';

import type { ChatThread } from '../types';
import { qk } from './query-keys';
import { clearTestClients, queryWrapper } from './testing';
import { useUnreadCount } from './use-unread-count';

jest.mock('@/services', () => {
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  return { ...contracts, services: { chat: { listThreads: jest.fn() } } };
});

const chat = jest.mocked(servicesModule.services.chat);

const thread = (id: string, unreadCount: number, blockedByMe?: boolean): ChatThread => ({
  id,
  kind: 'direct',
  participants: [],
  unreadCount,
  updatedAt: '2026-12-05T09:00:00.000Z',
  blockedByMe,
});

afterEach(() => {
  chat.listThreads.mockReset();
  clearTestClients();
});

it('is 0 and fetches nothing while signed out', async () => {
  useSessionStore.setState({ status: 'signedOut', userId: null });
  const { wrapper } = queryWrapper();
  const hook = await renderHook(() => useUnreadCount(), { wrapper });
  expect(hook.result.current).toBe(0);
  expect(chat.listThreads).not.toHaveBeenCalled();
  await hook.unmount();
});

it('adds up unread messages, skipping blocked chats, and follows the inbox cache', async () => {
  useSessionStore.setState({ status: 'signedIn', userId: 'me' });
  chat.listThreads.mockResolvedValue([thread('a', 2), thread('b', 0), thread('c', 5, true), thread('d', 1)]);
  const { client, wrapper } = queryWrapper();
  const hook = await renderHook(() => useUnreadCount(), { wrapper });

  await waitFor(() => expect(hook.result.current).toBe(3));

  // Reading a chat clears its count in the shared inbox query (useMarkRead does this optimistically).
  await act(async () =>
    client.setQueryData<ChatThread[]>(qk.threads(), (list) => list?.map((t) => (t.id === 'a' ? { ...t, unreadCount: 0 } : t))),
  );
  await waitFor(() => expect(hook.result.current).toBe(1));
  await hook.unmount();
});
