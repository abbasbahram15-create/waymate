import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Icon, Text, type IonIconName } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import type { ChatMessage } from '@/services/types';

import { systemText } from './system-text';

const ICONS: Record<string, IonIconName> = {
  'system.bookingRequested': 'hand-left',
  'system.bookingConfirmed': 'checkmark-circle',
  'system.bookingDeclined': 'close-circle',
  'system.bookingCancelled': 'close-circle',
  'system.riderJoined': 'person-add',
  'system.riderLeft': 'person-remove',
  'system.tripStarted': 'car',
  'system.tripCompleted': 'flag',
  'system.tripCancelled': 'close-circle',
  'system.priceAgreed': 'pricetag',
  'system.pickedUp': 'walk',
};

/** A centred notice in the thread ("Ahmed confirmed the booking."). */
export function SystemMessage({ message }: { message: ChatMessage }) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const theme = useTheme();
  const text = systemText(message, t, f);
  const icon = ICONS[message.systemKey ?? ''] ?? 'information-circle';
  return (
    <View style={styles.wrap} accessible accessibilityRole="text" accessibilityLabel={text}>
      <View style={[styles.pill, { backgroundColor: theme.colors.surfaceAlt }]}>
        <Icon name={icon} size={16} color="textSecondary" />
        <Text variant="caption" color="textSecondary" align="center" style={styles.text}>
          {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: spacing.xs, paddingHorizontal: spacing.lg },
  pill: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.lg, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, maxWidth: '100%' },
  text: { flexShrink: 1 },
});
