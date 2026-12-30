/**
 * Sending with an outbox: the message is stored before the request goes out, and removed only when the
 * server has it. Retrying a failed message reuses its `clientId`.
 */
import { useCallback } from 'react';

import { isServiceError } from '@/services/contracts';
import { useMyId, useSendMessage } from '@/services/queries';
import type { ChatMessage, ID, SendMessageInput } from '@/services/types';

import { useOutboxStore, type OutboxEntry } from './outbox-store';

export interface SendFailure {
  code: string;
  retryAfterS?: number;
}

/** The message as it shows while unsent. */
export function outboxMessage(entry: OutboxEntry): ChatMessage {
  const { input } = entry;
  return {
    id: `local:${input.clientId}`,
    threadId: entry.threadId,
    senderId: entry.senderId,
    kind: input.kind,
    text: input.text,
    priceOffer: input.priceOffer ? { ...input.priceOffer, status: 'pending' } : undefined,
    location: input.location,
    createdAt: entry.createdAt,
    status: entry.status === 'sending' ? 'sending' : 'failed',
    clientId: input.clientId,
  };
}

function failureOf(error: unknown): SendFailure {
  if (isServiceError(error)) {
    const retry = error.retryAfterS;
    return { code: error.code, retryAfterS: retry };
  }
  return { code: 'unknown' };
}

export function useChatSend(threadId: ID, onFailure?: (failure: SendFailure) => void) {
  const myId = useMyId();
  const mutation = useSendMessage(threadId);
  const { mutateAsync } = mutation;

  const run = useCallback(
    (input: SendMessageInput) => {
      mutateAsync(input).then(
        () => useOutboxStore.getState().remove(input.clientId),
        (error: unknown) => {
          const failure = failureOf(error);
          useOutboxStore.getState().setStatus(input.clientId, 'failed', failure.code);
          onFailure?.(failure);
        },
      );
    },
    [mutateAsync, onFailure],
  );

  /** Sends a new message. A second call with the same `clientId` while it is in flight does nothing. */
  const send = useCallback(
    (input: SendMessageInput) => {
      const store = useOutboxStore.getState();
      if (store.entries[input.clientId]) return;
      store.add({ threadId, senderId: myId ?? 'me', input, createdAt: new Date().toISOString(), status: 'sending' });
      run(input);
    },
    [threadId, myId, run],
  );

  /** Tries a failed message again (same `clientId`; a message already sending is left alone). */
  const retry = useCallback(
    (clientId: string) => {
      const store = useOutboxStore.getState();
      const entry = store.entries[clientId];
      if (!entry || entry.status === 'sending') return;
      store.setStatus(clientId, 'sending');
      run(entry.input);
    },
    [run],
  );

  return { send, retry };
}
