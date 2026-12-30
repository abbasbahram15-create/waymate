/** Turns a system chat message (`systemKey` + params, ARCHITECTURE §10.2) into text in the reader's language. */
import type { TFunction } from 'i18next';

import type { Formatters } from '@/i18n/format';
import type { ChatMessage } from '@/services/types';

/** The keys in ARCHITECTURE §10.2. */
export const SYSTEM_KEYS = [
  'system.bookingRequested',
  'system.bookingConfirmed',
  'system.bookingDeclined',
  'system.bookingCancelled',
  'system.riderJoined',
  'system.riderLeft',
  'system.tripStarted',
  'system.tripCompleted',
  'system.tripCancelled',
  'system.priceAgreed',
  'system.pickedUp',
] as const;
export type SystemKey = (typeof SYSTEM_KEYS)[number];

const isSystemKey = (key: string | undefined): key is SystemKey => SYSTEM_KEYS.some((k) => k === key);

/** Same spelling as the price offer card: "3,000 IQD per seat". */
export function priceText(t: TFunction<'chat'>, f: Formatters, amount: number, per: 'seat' | 'trip', currency: 'IQD' | 'USD' = 'IQD'): string {
  return t(per === 'seat' ? 'offer.perSeatAmount' : 'offer.perTripAmount', { amount: f.currency(amount, currency) });
}

export function systemText(message: Pick<ChatMessage, 'systemKey' | 'systemParams'>, t: TFunction<'chat'>, f: Formatters): string {
  const key = message.systemKey;
  if (!isSystemKey(key)) return t('system.unknown');
  const p = message.systemParams ?? {};
  const name = typeof p.name === 'string' && p.name ? p.name : t('system.someone');
  switch (key) {
    case 'system.bookingRequested': {
      const count = Math.max(1, Number(p.seats ?? 1));
      return t('system.bookingRequested', { name, seats: t('seatCount', { count, value: f.number(count) }) });
    }
    case 'system.bookingConfirmed':
    case 'system.bookingDeclined':
    case 'system.bookingCancelled':
    case 'system.riderJoined':
    case 'system.riderLeft':
    case 'system.pickedUp':
      return t(key, { name });
    case 'system.tripStarted':
    case 'system.tripCompleted':
      return t(key);
    case 'system.tripCancelled':
      return typeof p.reason === 'string' && p.reason ? t('system.tripCancelledReason', { reason: p.reason }) : t('system.tripCancelled');
    case 'system.priceAgreed': {
      const per = p.per === 'trip' ? 'trip' : 'seat';
      const currency = p.currency === 'USD' ? 'USD' : 'IQD';
      return t('system.priceAgreed', { price: priceText(t, f, Number(p.amount ?? 0), per, currency) });
    }
  }
}
