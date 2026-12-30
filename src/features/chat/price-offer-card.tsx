import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Badge, Button, Icon, Text, useToast } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useRespondToPriceOffer } from '@/services/queries';
import type { ChatMessage } from '@/services/types';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { priceText } from './system-text';

export interface PriceOfferCardProps {
  message: ChatMessage;
  isMine: boolean;
  /** First name of the sender, for "Offer from Ahmed". */
  senderName: string;
  /** The offer can be answered here (a direct chat, and it is the other person's). */
  canRespond: boolean;
}

/** A price offer in the thread: the amount, its status, and Accept / Decline for the person it is meant for. */
export function PriceOfferCard({ message, isMine, senderName, canRespond }: PriceOfferCardProps) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const theme = useTheme();
  const toast = useToast();
  const respond = useRespondToPriceOffer();
  const offer = message.priceOffer;
  if (!offer) return null;

  const price = priceText(t, f, offer.amount, offer.per, offer.currency);
  const pending = offer.status === 'pending';
  const answerable = pending && !isMine && canRespond && !message.id.startsWith('local:');
  const statusTone = offer.status === 'accepted' ? 'success' : offer.status === 'declined' ? 'danger' : pending ? 'accent' : 'neutral';
  const statusLabel =
    offer.status === 'accepted'
      ? t('offer.accepted')
      : offer.status === 'declined'
        ? t('offer.declined')
        : offer.status === 'withdrawn'
          ? t('offer.withdrawn')
          : isMine
            ? t('offer.pending')
            : t('offer.pendingYou');
  const who = isMine ? t('offer.yourOffer') : t('offer.theirOffer', { name: senderName });

  const answer = (accept: boolean) => {
    haptic(accept ? 'success' : 'light');
    respond.mutate(
      { messageId: message.id, accept },
      { onSuccess: () => toast.show({ message: accept ? t('offer.acceptedToast', { price }) : t('offer.declinedToast'), tone: accept ? 'success' : 'neutral' }) },
    );
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.colors.surface, borderColor: offer.status === 'accepted' ? theme.colors.success : theme.colors.border },
        isMine ? styles.mine : styles.theirs,
      ]}
      accessible={!answerable}
      accessibilityLabel={t('offer.a11y', { who, price, status: statusLabel })}
      testID={`offer-${message.id}`}
    >
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: theme.colors.accentSoft }]}>
          <Icon name="pricetag" size={18} color="accent" />
        </View>
        <Text variant="caption" color="textSecondary" weight="600" style={styles.flex} numberOfLines={2}>
          {who}
        </Text>
        <Badge label={statusLabel} tone={statusTone} soft />
      </View>
      <Text variant="headline" weight="800" style={offer.status === 'declined' || offer.status === 'withdrawn' ? styles.struck : undefined}>
        {price}
      </Text>
      {offer.status === 'accepted' ? (
        <Text variant="caption" color="textSecondary">
          {t('offer.payDirect')}
        </Text>
      ) : null}
      {answerable ? (
        <View style={styles.actions}>
          <Button title={t('offer.decline')} variant="secondary" onPress={() => answer(false)} disabled={respond.isPending} style={styles.flex} />
          <Button title={t('offer.accept')} onPress={() => answer(true)} loading={respond.isPending} style={styles.flex} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: spacing.xs, width: 280, maxWidth: '88%' },
  mine: { alignSelf: 'flex-end' },
  theirs: { alignSelf: 'flex-start' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  struck: { textDecorationLine: 'line-through', opacity: 0.6 },
  actions: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
});
