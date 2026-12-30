/**
 * The few texts the server itself writes into responses. Everything else the user reads is translated in
 * the app (system chat messages travel as keys + params). Kurdish uses Kurdish letters (ک ی ە ێ ۆ ڕ ڵ).
 */
import type { LanguageCode, LocalizedText } from '@/services/types';

export const SERVER_TEXTS = {
  /** Name shown for an account that was deleted (past chats and bookings keep a row). */
  deletedUser: { en: 'Deleted user', ar: 'مستخدم محذوف', ckb: 'بەکارهێنەری سڕاوە' },
  /** Area label when no known neighbourhood or city is near. */
  nearbyArea: { en: 'Nearby area', ar: 'منطقة قريبة', ckb: 'ناوچەیەکی نزیک' },
} as const satisfies Record<string, Required<LocalizedText>>;

/** `text` in `lang`, falling back to English. */
export function localized(text: LocalizedText, lang: LanguageCode): string {
  return (lang === 'en' ? text.en : text[lang]) || text.en;
}

export function serverText(key: keyof typeof SERVER_TEXTS, lang: LanguageCode): string {
  return localized(SERVER_TEXTS[key], lang);
}
