/** Names and avatars of the people in a chat, in the reader's language. */
import type { TFunction } from 'i18next';

import type { ChatThread, ID, LanguageCode, PublicProfile } from '@/services/types';

/** The person's name spelled in the UI language when they gave one (`altNames`), else as they typed it. */
export function profileName(person: Pick<PublicProfile, 'displayName' | 'altNames'>, language: LanguageCode): string {
  return person.altNames?.[language]?.trim() || person.displayName;
}

export function othersIn(thread: Pick<ChatThread, 'participants'>, myId: ID | null | undefined): PublicProfile[] {
  return thread.participants.filter((p) => p.id !== myId);
}

/** The other person of a direct chat. */
export function otherPerson(thread: Pick<ChatThread, 'kind' | 'participants'>, myId: ID | null | undefined): PublicProfile | undefined {
  return thread.kind === 'direct' ? othersIn(thread, myId)[0] : undefined;
}

/** Direct: the other person's name. Group: the trip title when known, else a generic name. */
export function threadTitle(
  thread: ChatThread,
  myId: ID | null | undefined,
  language: LanguageCode,
  t: TFunction<'chat'>,
  tripTitle?: string,
): string {
  const other = otherPerson(thread, myId);
  if (other) return profileName(other, language);
  return thread.title ?? tripTitle ?? t('inbox.groupTitle');
}

/** Short member list of a group: "Ahmed, Sara, Noor". */
export function memberNames(thread: ChatThread, myId: ID | null | undefined, language: LanguageCode, join: (parts: string[]) => string): string {
  return join(othersIn(thread, myId).map((p) => profileName(p, language)));
}
