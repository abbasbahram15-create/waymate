/** Per-device inbox choices: muted chats and chats deleted from this phone (they return with a newer message). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { ChatThread, ID, ISODateTime } from '@/services/types';

interface ThreadPrefsState {
  muted: Record<ID, true>;
  /** Thread id → activity time (`updatedAt`) it had when deleted. */
  deleted: Record<ID, ISODateTime>;
  toggleMute(threadId: ID): void;
  deleteLocally(thread: Pick<ChatThread, 'id' | 'updatedAt'>): void;
}

export const useThreadPrefsStore = create<ThreadPrefsState>()(
  persist(
    (set) => ({
      muted: {},
      deleted: {},
      toggleMute: (threadId) =>
        set((s) => {
          const { [threadId]: wasMuted, ...rest } = s.muted;
          return { muted: wasMuted ? rest : { ...s.muted, [threadId]: true } };
        }),
      deleteLocally: (thread) => set((s) => ({ deleted: { ...s.deleted, [thread.id]: thread.updatedAt } })),
    }),
    { name: 'axiaway.chat-prefs', version: 1, storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ muted: s.muted, deleted: s.deleted }) },
  ),
);

/** False for a chat deleted on this phone with nothing newer since. */
export function isVisibleThread(thread: Pick<ChatThread, 'id' | 'updatedAt'>, deleted: Record<ID, ISODateTime>): boolean {
  const at = deleted[thread.id];
  return !at || Date.parse(thread.updatedAt) > Date.parse(at);
}
