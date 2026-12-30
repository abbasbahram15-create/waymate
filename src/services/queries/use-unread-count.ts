import { useQuery } from '@tanstack/react-query';

import type { ChatThread } from '../types';
import { useSignedIn } from './session';
import { threadsQuery } from './use-chat';

function sumUnread(threads: ChatThread[]): number {
  let total = 0;
  for (const t of threads) if (!t.blockedByMe) total += t.unreadCount;
  return total;
}

/** Total unread chat messages (Inbox tab badge). Shares the inbox query, so realtime-sync keeps it current. */
export function useUnreadCount(): number {
  const signedIn = useSignedIn();
  const { data } = useQuery({ ...threadsQuery(signedIn), select: sumUnread });
  return signedIn ? (data ?? 0) : 0;
}
