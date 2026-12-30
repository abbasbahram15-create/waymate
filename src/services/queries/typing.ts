/**
 * Who is typing in which chat, fed by realtime `typing` events. An entry expires on its own after a few
 * seconds, so a lost "stopped typing" event never leaves the indicator on.
 */
import { create } from 'zustand';

import type { ID } from '../types';

/** A typing event keeps the indicator on this long unless refreshed or stopped. */
export const TYPING_TTL_MS = 8000;

interface TypingState {
  /** threadId → user ids, in the order they started typing. */
  byThread: Record<ID, ID[]>;
  setTyping(threadId: ID, userId: ID, isTyping: boolean): void;
  clear(): void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const EMPTY: ID[] = [];

export const useTypingStore = create<TypingState>()((set, get) => {
  const remove = (threadId: ID, userId: ID) => {
    const users = get().byThread[threadId];
    if (!users?.includes(userId)) return;
    const rest = users.filter((id) => id !== userId);
    const byThread = { ...get().byThread };
    if (rest.length) byThread[threadId] = rest;
    else delete byThread[threadId];
    set({ byThread });
  };

  return {
    byThread: {},
    setTyping: (threadId, userId, isTyping) => {
      const key = `${threadId}:${userId}`;
      const timer = timers.get(key);
      if (timer) clearTimeout(timer);
      timers.delete(key);
      if (!isTyping) {
        remove(threadId, userId);
        return;
      }
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          remove(threadId, userId);
        }, TYPING_TTL_MS),
      );
      const users = get().byThread[threadId] ?? EMPTY;
      if (!users.includes(userId)) set({ byThread: { ...get().byThread, [threadId]: [...users, userId] } });
    },
    clear: () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      set({ byThread: {} });
    },
  };
});

/** Ids of the other people typing in a thread right now (empty array when nobody is). */
export function useTypingUsers(threadId: ID | null | undefined): ID[] {
  return useTypingStore((s) => (threadId ? (s.byThread[threadId] ?? EMPTY) : EMPTY));
}
