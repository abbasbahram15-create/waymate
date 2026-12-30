/**
 * Optimistic chat sends (plan F2 Step 8): the message shows at once as `sending`, is replaced by the
 * server's copy (matched by `clientId`, never doubled) and turns `failed` on error; sending it again with
 * `resendInput` delivers it once.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as servicesModule from '@/services';
import { useSessionStore } from '@/stores/session-store';
import { setLogSink } from '@/utils/logger';

import { ServiceError } from '../contracts';
import type { MockBackend } from '../mock';
import { SEED_IDS } from '../mock/seed-ids';
import { BAGHDAD } from '../mock/test-helpers';
import type { ChatMessage, ID, SendMessageInput } from '../types';
import { clearTestClients, queryWrapper } from './testing';
import { resendInput, useMessages, useSendMessage } from './use-chat';

jest.mock('@/services', () => {
  const helpers = jest.requireActual<typeof import('@/services/mock/test-helpers')>('@/services/mock/test-helpers');
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  const backend = helpers.testBackend();
  return { ...contracts, services: backend.services, testBackend: backend };
});

const backend = (servicesModule as unknown as { testBackend: MockBackend }).testBackend;
const { services } = backend;

/** My direct chat with Ahmed (the driver of my confirmed booking). */
const THREAD = SEED_IDS.threads.ahmed;
let me: ID;

beforeAll(async () => {
  setLogSink(() => {});
  await services.demo?.ensureSeeded?.(BAGHDAD);
  const session = await services.demo?.signInDemoUser?.();
  if (!session) throw new Error('signInDemoUser is missing');
  me = session.userId;
  useSessionStore.setState({ status: 'signedIn', userId: me });
});

afterAll(() => {
  backend.dispose();
  setLogSink(null);
});

afterEach(() => {
  jest.restoreAllMocks();
  clearTestClients();
});

async function renderChat() {
  const { wrapper } = queryWrapper();
  const hook = await renderHook(() => ({ messages: useMessages(THREAD), send: useSendMessage(THREAD) }), { wrapper });
  await waitFor(() => expect(hook.result.current.messages.data?.length).toBeGreaterThan(0));
  const withClientId = (clientId: string): ChatMessage[] =>
    hook.result.current.messages.data?.filter((m) => m.clientId === clientId) ?? [];
  return { ...hook, withClientId };
}

describe('useSendMessage', () => {
  it('shows the message at once, then the server copy in its place', async () => {
    const { result, withClientId, unmount } = await renderChat();
    const before = result.current.messages.data?.length ?? 0;

    const send = services.chat.send;
    let deliver: () => void = () => {};
    jest.spyOn(services.chat, 'send').mockImplementationOnce(
      (threadId: ID, input: SendMessageInput) =>
        new Promise<ChatMessage>((resolve, reject) => {
          deliver = () => void send(threadId, input).then(resolve, reject);
        }),
    );

    await act(async () => {
      result.current.send.mutate({ kind: 'text', text: 'On my way', clientId: 'msg-test-1' });
    });
    await waitFor(() => expect(withClientId('msg-test-1')).toHaveLength(1));
    expect(result.current.messages.data?.at(-1)).toMatchObject({
      id: 'local:msg-test-1',
      senderId: me,
      text: 'On my way',
      status: 'sending',
    });

    await act(async () => deliver());
    await waitFor(() => expect(result.current.send.isSuccess).toBe(true));
    const [sent] = withClientId('msg-test-1');
    expect(withClientId('msg-test-1')).toHaveLength(1);
    expect(sent.id).not.toMatch(/^local:/);
    expect(sent.status).toBe('sent');
    expect(result.current.messages.data).toHaveLength(before + 1);
    await unmount();
  });

  it('sent while the chat is still loading: the load still finishes, then shows the message', async () => {
    // The first page is read before the send but arrives after it.
    const list = services.chat.listMessages;
    let arrive: () => void = () => {};
    jest.spyOn(services.chat, 'listMessages').mockImplementationOnce((threadId, opts) => {
      const read = list(threadId, opts);
      return new Promise<ChatMessage[]>((resolve, reject) => {
        arrive = () => void read.then(resolve, reject);
      });
    });
    const send = services.chat.send;
    let deliver: () => void = () => {};
    jest.spyOn(services.chat, 'send').mockImplementationOnce(
      (threadId: ID, input: SendMessageInput) =>
        new Promise<ChatMessage>((resolve, reject) => {
          deliver = () => void send(threadId, input).then(resolve, reject);
        }),
    );
    const { wrapper } = queryWrapper();
    const { result, unmount } = await renderHook(() => ({ messages: useMessages(THREAD), send: useSendMessage(THREAD) }), {
      wrapper,
    });
    const withClientId = (clientId: string) => result.current.messages.data?.filter((m) => m.clientId === clientId) ?? [];
    expect(result.current.messages.isLoading).toBe(true);

    await act(async () => {
      result.current.send.mutate({ kind: 'text', text: 'Hello, I am outside', clientId: 'msg-test-3' });
    });
    await act(async () => arrive());
    await waitFor(() => expect(withClientId('msg-test-3')).toHaveLength(1));
    expect(withClientId('msg-test-3')[0].status).toBe('sending');

    await act(async () => deliver());
    await waitFor(() => expect(withClientId('msg-test-3')[0]?.status).toBe('sent'));
    expect(withClientId('msg-test-3')).toHaveLength(1);
    await unmount();
  });

  it('marks the message failed on error; sending it again delivers it once', async () => {
    const { result, withClientId, unmount } = await renderChat();
    jest.spyOn(services.chat, 'send').mockRejectedValueOnce(new ServiceError('network', 'Offline'));

    await act(async () => {
      result.current.send.mutate({ kind: 'text', text: 'Are you there?', clientId: 'msg-test-2' });
    });
    await waitFor(() => expect(withClientId('msg-test-2')[0]?.status).toBe('failed'));
    const [failed] = withClientId('msg-test-2');
    expect(resendInput(failed)).toEqual({ kind: 'text', text: 'Are you there?', clientId: 'msg-test-2' });

    // Retried twice (a double tap): still one message, here and on the server.
    await act(async () => {
      result.current.send.mutate(resendInput(failed));
      result.current.send.mutate(resendInput(failed));
    });
    await waitFor(() => expect(withClientId('msg-test-2')[0]?.status).toBe('sent'));
    expect(withClientId('msg-test-2')).toHaveLength(1);
    const onServer = await services.chat.listMessages(THREAD);
    expect(onServer.filter((m) => m.clientId === 'msg-test-2')).toHaveLength(1);
    await unmount();
  });
});
