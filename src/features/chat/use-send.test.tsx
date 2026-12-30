/**
 * Offline sends (internet shutdowns): a message that cannot be sent stays as "failed" in the outbox, survives
 * the chat screen unmounting, and is delivered exactly once when retried.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as servicesModule from '@/services';
import { ServiceError } from '@/services/contracts';
import type { MockBackend } from '@/services/mock';
import { SEED_IDS } from '@/services/mock/seed-ids';
import { BAGHDAD } from '@/services/mock/test-helpers';
import { clearTestClients, queryWrapper } from '@/services/queries/testing';
import type { ChatMessage, SendMessageInput } from '@/services/types';
import { useSessionStore } from '@/stores/session-store';
import { setLogSink } from '@/utils/logger';

import { useOutboxStore } from './outbox-store';
import { useChatSend } from './use-send';

jest.mock('@/services', () => {
  const helpers = jest.requireActual<typeof import('@/services/mock/test-helpers')>('@/services/mock/test-helpers');
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  const backend = helpers.testBackend();
  return { ...contracts, services: backend.services, testBackend: backend };
});

const backend = (servicesModule as unknown as { testBackend: MockBackend }).testBackend;
const { services } = backend;
const THREAD = SEED_IDS.threads.ahmed;

beforeAll(async () => {
  setLogSink(() => {});
  await services.demo?.ensureSeeded?.(BAGHDAD);
  const session = await services.demo?.signInDemoUser?.();
  if (!session) throw new Error('signInDemoUser is missing');
  useSessionStore.setState({ status: 'signedIn', userId: session.userId });
});

afterAll(() => {
  backend.dispose();
  setLogSink(null);
});

afterEach(() => {
  jest.restoreAllMocks();
  useOutboxStore.getState().clear();
  clearTestClients();
});

const input = (clientId: string, text: string): SendMessageInput => ({ kind: 'text', text, clientId });
const countWith = async (clientId: string): Promise<ChatMessage[]> =>
  (await services.chat.listMessages(THREAD, { limit: 100 })).filter((m) => m.clientId === clientId);

describe('useChatSend', () => {
  it('keeps a message that failed offline, and delivers it once when retried (even after the screen was left)', async () => {
    const real = services.chat.send.bind(services.chat);
    const spy = jest.spyOn(services.chat, 'send').mockRejectedValueOnce(new ServiceError('network'));
    const failures: string[] = [];
    const { wrapper } = queryWrapper();

    const first = await renderHook(() => useChatSend(THREAD, (f) => failures.push(f.code)), { wrapper });
    await act(async () => first.result.current.send(input('c-offline', 'hello offline')));
    await waitFor(() => expect(useOutboxStore.getState().entries['c-offline']?.status).toBe('failed'));
    expect(failures).toEqual(['network']);
    expect(await countWith('c-offline')).toHaveLength(0);

    // Leave and reopen the chat: the unsent message is still there.
    await first.unmount();
    const second = await renderHook(() => useChatSend(THREAD), { wrapper });
    expect(useOutboxStore.getState().entries['c-offline']?.status).toBe('failed');

    spy.mockImplementation(real);
    // Two quick taps on "Tap to retry": one request.
    await act(async () => {
      second.result.current.retry('c-offline');
      second.result.current.retry('c-offline');
    });
    await waitFor(() => expect(useOutboxStore.getState().entries['c-offline']).toBeUndefined());
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await countWith('c-offline')).toHaveLength(1);
  });

  it('ignores a second send of the same clientId and never doubles it on the server', async () => {
    const { wrapper } = queryWrapper();
    const { result } = await renderHook(() => useChatSend(THREAD), { wrapper });
    await act(async () => {
      result.current.send(input('c-double', 'once'));
      result.current.send(input('c-double', 'once'));
    });
    await waitFor(() => expect(useOutboxStore.getState().entries['c-double']).toBeUndefined());
    expect(await countWith('c-double')).toHaveLength(1);
  });

  it('keeps the rate-limit wait for the screen to show', async () => {
    jest.spyOn(services.chat, 'send').mockRejectedValueOnce(new ServiceError('rate_limited', 'slow down', { retryAfterS: 12 }));
    const failures: { code: string; retryAfterS?: number }[] = [];
    const { wrapper } = queryWrapper();
    const { result } = await renderHook(() => useChatSend(THREAD, (f) => failures.push(f)), { wrapper });
    await act(async () => result.current.send(input('c-rate', 'fast')));
    await waitFor(() => expect(failures).toEqual([{ code: 'rate_limited', retryAfterS: 12 }]));
    expect(useOutboxStore.getState().entries['c-rate']?.error).toBe('rate_limited');
  });
});
