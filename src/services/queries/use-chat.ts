/** Chat: inbox, threads, messages (paged, optimistic sends), price offers. */
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { services } from '@/services';
import { useSessionStore } from '@/stores/session-store';

import type { ChatMessage, ChatThread, ID, ISODateTime, SendMessageInput } from '../types';
import {
  cancelRefetches,
  patchWhenLoaded,
  setMessageStatus,
  updateThread,
  upsertMessage,
  upsertThread,
  type MessagePages,
} from './cache';
import { qk } from './query-keys';
import { useSignedIn } from './session';

export { useTypingUsers } from './typing';

/** Messages per page; older pages load with `fetchNextPage()`. */
export const MESSAGES_PAGE_SIZE = 50;

/** The inbox query, shared with `useUnreadCount`. */
export function threadsQuery(signedIn: boolean) {
  return { queryKey: qk.threads(), queryFn: () => services.chat.listThreads(), enabled: signedIn };
}

/** My chats, latest activity first. */
export function useThreads() {
  const signedIn = useSignedIn();
  return useQuery(threadsQuery(signedIn));
}

/** One chat. Shows the inbox copy at once while the fresh one loads. */
export function useThread(threadId: ID | null | undefined) {
  const signedIn = useSignedIn();
  const client = useQueryClient();
  return useQuery({
    queryKey: qk.thread(threadId ?? ''),
    queryFn: () => services.chat.getThread(threadId as ID),
    enabled: signedIn && !!threadId,
    placeholderData: () => client.getQueryData<ChatThread[]>(qk.threads())?.find((t) => t.id === threadId),
  });
}

/** Oldest → newest across the loaded pages (pages[0] is the newest page). */
function flattenPages(data: MessagePages): ChatMessage[] {
  return [...data.pages].reverse().flat();
}

/**
 * Messages of a thread, oldest first (`data`). `fetchNextPage()` loads older messages; realtime-sync
 * appends new ones.
 */
export function useMessages(threadId: ID | null | undefined) {
  const signedIn = useSignedIn();
  return useInfiniteQuery({
    queryKey: qk.messages(threadId ?? ''),
    queryFn: ({ pageParam }) => services.chat.listMessages(threadId as ID, { before: pageParam, limit: MESSAGES_PAGE_SIZE }),
    initialPageParam: undefined as ISODateTime | undefined,
    getNextPageParam: (lastPage: ChatMessage[]) => (lastPage.length < MESSAGES_PAGE_SIZE ? undefined : lastPage[0]?.createdAt),
    select: flattenPages,
    enabled: signedIn && !!threadId,
  });
}

/** The message as it shows while sending. */
function optimisticMessage(threadId: ID, input: SendMessageInput, senderId: ID): ChatMessage {
  return {
    id: `local:${input.clientId}`,
    threadId,
    senderId,
    kind: input.kind,
    text: input.text,
    priceOffer: input.priceOffer ? { ...input.priceOffer, status: 'pending' } : undefined,
    location: input.location,
    createdAt: new Date().toISOString(),
    status: 'sending',
    clientId: input.clientId,
  };
}

/** The input that sends a failed message again (same `clientId`, so the server never doubles it). */
export function resendInput(message: ChatMessage): SendMessageInput {
  return {
    kind: message.kind === 'price_offer' || message.kind === 'location' ? message.kind : 'text',
    text: message.text,
    priceOffer: message.priceOffer
      ? {
          amount: message.priceOffer.amount,
          currency: message.priceOffer.currency,
          per: message.priceOffer.per,
          bookingId: message.priceOffer.bookingId,
        }
      : undefined,
    location: message.location,
    clientId: message.clientId ?? message.id,
  };
}

/**
 * Sends a text, price offer or location. Optimistic: the message shows at once as `sending`, is
 * replaced by the server's copy (matched by `clientId`) and turns `failed` on error. Create the
 * `clientId` with `newId('msg')` from `@/utils/id`; reuse it to retry (`resendInput`).
 */
export function useSendMessage(threadId: ID) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SendMessageInput) => services.chat.send(threadId, input),
    onMutate: async (input: SendMessageInput) => {
      const key = qk.messages(threadId);
      await cancelRefetches(client, key);
      const optimistic = optimisticMessage(threadId, input, useSessionStore.getState().userId ?? 'me');
      // Sent while the chat is still loading: shown once it has loaded.
      patchWhenLoaded(client, key, () => upsertMessage(client, optimistic));
    },
    onSuccess: (message: ChatMessage) => patchWhenLoaded(client, qk.messages(threadId), () => upsertMessage(client, message)),
    onError: (_error, input) =>
      patchWhenLoaded(client, qk.messages(threadId), () => setMessageStatus(client, threadId, input.clientId, 'failed')),
  });
}

/** Marks a thread read (unread badge clears at once). */
export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (threadId: ID) => services.chat.markRead(threadId),
    onMutate: (threadId: ID) => updateThread(client, threadId, (t) => (t.unreadCount ? { ...t, unreadCount: 0 } : t)),
    onError: () => void client.invalidateQueries({ queryKey: qk.threads() }),
  });
}

function cacheThread(client: QueryClient, thread: ChatThread): void {
  client.setQueryData(qk.thread(thread.id), thread);
  upsertThread(client, thread);
}

/** Finds or creates the 1:1 chat with another user (optionally about a trip or booking). */
export function useOpenDirectThread() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: ID; context?: { tripId?: ID; bookingId?: ID } }) =>
      services.chat.openDirectThread(input.userId, input.context),
    onSuccess: (thread: ChatThread) => cacheThread(client, thread),
  });
}

/** Accept or decline the other person's price offer. Accepting records the agreed price on the booking. */
export function useRespondToPriceOffer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { messageId: ID; accept: boolean }) => services.chat.respondToPriceOffer(input.messageId, input.accept),
    onSuccess: (message: ChatMessage) => {
      upsertMessage(client, message);
      if (message.priceOffer?.bookingId) {
        void client.invalidateQueries({ queryKey: qk.booking(message.priceOffer.bookingId) });
      }
      void client.invalidateQueries({ queryKey: qk.myBookings() });
      void client.invalidateQueries({ queryKey: qk.tripBookingsAll() });
    },
  });
}
