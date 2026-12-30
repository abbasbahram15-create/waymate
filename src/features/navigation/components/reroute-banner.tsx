import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

/** "Finding a new route…": a subtle pill under the turn banner. */
export function RerouteBanner() {
  const { t } = useTranslation('drive');
  const theme = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]} accessibilityLiveRegion="polite" testID="reroute-banner">
      <ActivityIndicator size="small" color={theme.colors.primary} />
      <Text variant="callout" weight="600">
        {t('navigate.rerouting')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
});
