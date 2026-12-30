import type { Currency } from '@/services/types';

/** Amounts offered with one tap in the price sheet (IQD). */
export const PRICE_PRESETS = [1000, 2000, 3000, 5000, 10000] as const;
export const MAX_MESSAGE_LENGTH = 1000;
/** Custom offers: whole dinars, a sensible range. */
export const MIN_OFFER = 250;
export const MAX_OFFER = 500000;
export const OFFER_CURRENCY: Currency = 'IQD';
/** Quick replies: keys under `chat:quick.*`. */
export const QUICK_REPLY_KEYS = ['outside', 'late', 'onMyWay', 'whereExactly'] as const;
export type QuickReplyKey = (typeof QUICK_REPLY_KEYS)[number];
