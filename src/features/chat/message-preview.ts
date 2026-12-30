/** One-line preview of a message for the inbox. */
import type { TFunction } from 'i18next';

import type { Formatters } from '@/i18n/format';
import type { ChatMessage, ID } from '@/services/types';

import { priceText, systemText } from './system-text';

export function messagePreview(message: ChatMessage | undefined, myId: ID | null | undefined, t: TFunction<'chat'>, f: Formatters): string {
  if (!message) return t('inbox.noMessages');
  const mine = message.senderId === myId;
  switch (message.kind) {
    case 'system':
      return systemText(message, t, f);
    case 'price_offer': {
      const offer = message.priceOffer;
      if (!offer) return t('inbox.noMessages');
      const price = priceText(t, f, offer.amount, offer.per, offer.currency);
      return t(mine ? 'inbox.preview.yourOffer' : 'inbox.preview.offer', { price });
    }
    case 'location':
      return t(mine ? 'inbox.preview.yourLocation' : 'inbox.preview.location');
    case 'text':
      return mine ? t('inbox.preview.you', { text: message.text ?? '' }) : (message.text ?? '');
  }
}
