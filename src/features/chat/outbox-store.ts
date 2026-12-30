/**
 * Messages that have not reached the server yet. A message sent offline (internet shutdowns happen) stays
 * here as "Not sent", survives leaving the chat and restarting the app, and is sent again with the same
 * `clientId`, so the server never stores it twice.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { ID, ISODateTime, SendMessageInput } from '@/services/types';
import { useSessionStore } from '@/stores/session-store';

export type OutboxStatus = 'sending' | 'failed';

export interface OutboxEntry {
  threadId: ID;
  senderId: ID;
  input: SendMessageInput;
  createdAt: ISODateTime;
  status: OutboxStatus;
  /** Error code of the last failure (`network`, `rate_limited`, `blocked` ...). */
  error?: string;
}

interface OutboxState {
  /** By `clientId`. */
  entries: Record<string, OutboxEntry>;
  add(entry: OutboxEntry): void;
  setStatus(clientId: string, status: OutboxStatus, error?: string): void;
  remove(clientId: string): void;
  clear(): void;
}

export const useOutboxStore = create<OutboxState>()(
  persist(
    (set) => ({
      entries: {},
      add: (entry) => set((s) => ({ entries: { ...s.entries, [entry.input.clientId]: entry } })),
      setStatus: (clientId, status, error) =>
        set((s) => {
          const entry = s.entries[clientId];
          if (!entry) return s;
          return { entries: { ...s.entries, [clientId]: { ...entry, status, error: status === 'failed' ? error : undefined } } };
        }),
      remove: (clientId) =>
        set((s) => {
          if (!s.entries[clientId]) return s;
          const { [clientId]: _removed, ...rest } = s.entries;
          return { entries: rest };
        }),
      clear: () => set({ entries: {} }),
    }),
    {
      name: 'axiaway.chat-outbox',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ entries: s.entries }),
      // A send that was in flight when the app closed has an unknown result: show it as not sent; a retry
      // is safe because it carries the same clientId.
      merge: (persisted, current) => {
        const saved = (persisted as { entries?: Record<string, OutboxEntry> } | undefined)?.entries ?? {};
        const entries: Record<string, OutboxEntry> = {};
        for (const [id, entry] of Object.entries(saved)) entries[id] = { ...entry, status: 'failed' };
        return { ...current, entries: { ...entries, ...current.entries } };
      },
    },
  ),
);

/** Unsent messages belong to the account that wrote them. */
useSessionStore.subscribe((state, previous) => {
  if (previous.status === 'signedIn' && state.status !== 'signedIn') useOutboxStore.getState().clear();
});
