import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Icon, Text, cardSurface } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

/** "12 users nearby": a quiet pill on the map. */
export function NearbyChip({ count }: { count: number }) {
  const { t } = useTranslation('drive');
  const f = useFormat();
  const theme = useTheme();
  const label = count > 0 ? t('map.nearby', { count, n: f.number(count) }) : t('map.nearbyNone');
  return (
    <View
      accessible
      accessibilityLabel={label}
      testID="nearby-chip"
      style={[styles.pill, cardSurface(theme, 'elevated'), theme.scheme === 'light' && { boxShadow: theme.shadows.raised }]}
    >
      <Icon name="people" size={18} color="primary" />
      <Text variant="callout" weight="600" numberOfLines={1} style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    flexShrink: 1,
    minWidth: 0,
  },
  label: { flexShrink: 1 },
});
