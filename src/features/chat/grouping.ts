/** Chat list shaping: who sent what in a row, and the day separators (Baghdad dates). */
import type { ChatMessage, ID, LocalDate } from '@/services/types';
import { baghdadParts } from '@/utils/time';

/** Messages by the same person closer together than this share one visual group. */
export const GROUP_WINDOW_MS = 5 * 60_000;

export type ChatItem =
  | { type: 'day'; date: LocalDate }
  | { type: 'message'; message: ChatMessage; isMine: boolean; isFirstInGroup: boolean; isLastInGroup: boolean };

const groupable = (m: ChatMessage) => m.kind !== 'system' && m.senderId !== 'system';

function continues(prev: ChatMessage, next: ChatMessage): boolean {
  if (!groupable(prev) || !groupable(next)) return false;
  if (prev.senderId !== next.senderId) return false;
  return Date.parse(next.createdAt) - Date.parse(prev.createdAt) <= GROUP_WINDOW_MS;
}

/**
 * Oldest-first messages → items with a day separator before the first message of each Baghdad day and
 * first/last flags for each run of one sender (a run breaks after 5 minutes and at a new day).
 */
export function groupMessages(messages: readonly ChatMessage[], myId: ID | null | undefined): ChatItem[] {
  const items: ChatItem[] = [];
  let lastDate: LocalDate | null = null;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    const date = baghdadParts(new Date(message.createdAt)).date;
    const newDay = date !== lastDate;
    if (newDay) items.push({ type: 'day', date });
    lastDate = date;
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const nextDate = next ? baghdadParts(new Date(next.createdAt)).date : null;
    items.push({
      type: 'message',
      message,
      isMine: message.senderId === myId,
      isFirstInGroup: newDay || !prev || !continues(prev, message),
      isLastInGroup: !next || nextDate !== date || !continues(message, next),
    });
  }
  return items;
}
