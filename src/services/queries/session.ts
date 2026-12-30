/** Session helpers shared by the query hooks. */
import { useSessionStore } from '@/stores/session-store';

import type { ID } from '../types';

/** True once bootstrap restored a signed-in session. User-scoped queries wait for it. */
export function useSignedIn(): boolean {
  return useSessionStore((s) => s.status === 'signedIn');
}

/** The signed-in user's id (null when signed out). */
export function useMyId(): ID | null {
  return useSessionStore((s) => (s.status === 'signedIn' ? s.userId : null));
}
