import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';

import { Chip } from '@/components/ui';
import { spacing } from '@/theme/tokens';

import { QUICK_REPLY_KEYS, type QuickReplyKey } from './constants';

export interface QuickRepliesProps {
  onPick: (key: QuickReplyKey, text: string) => void;
  /** Shown first: "Suggest a price" (direct chats) and "Share location". */
  onOffer?: () => void;
  onShareLocation?: () => void;
  disabled?: boolean;
}

/** A scrolling row of one-tap chips above the composer. */
export function QuickReplies({ onPick, onOffer, onShareLocation, disabled }: QuickRepliesProps) {
  const { t } = useTranslation('chat');
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      contentContainerStyle={styles.row}
      accessibilityLabel={t('quick.label')}
      style={styles.scroll}
    >
      {onOffer ? <Chip label={t('composer.offer')} icon={{ name: 'pricetag' }} tone="accent" onPress={onOffer} disabled={disabled} testID="chip-offer" /> : null}
      {onShareLocation ? <Chip label={t('composer.location')} icon={{ name: 'location' }} onPress={onShareLocation} disabled={disabled} testID="chip-location" /> : null}
      {QUICK_REPLY_KEYS.map((key) => (
        <Chip key={key} label={t(`quick.${key}`)} onPress={() => onPick(key, t(`quick.${key}`))} disabled={disabled} testID={`quick-${key}`} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
});
