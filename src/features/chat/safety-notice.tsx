import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

/** At the top of a thread: respectful chats, and Axiaway never asks for money or card details. */
export function SafetyNotice() {
  const { t } = useTranslation('chat');
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.colors.primarySoft }]} accessible accessibilityLabel={`${t('safety.title')}. ${t('safety.notice')}`} testID="safety-notice">
      <Icon name="shield-checkmark" size={22} color="primary" />
      <View style={styles.text}>
        <Text variant="callout" weight="700" color="primary">
          {t('safety.title')}
        </Text>
        <Text variant="callout" color="textSecondary">
          {t('safety.notice')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', borderRadius: radius.lg, padding: spacing.md, marginHorizontal: spacing.md, marginVertical: spacing.sm },
  text: { flex: 1, gap: 2 },
});
