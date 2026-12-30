import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { Icon, PressableScale, Text, cardSurface } from '@/components/ui';
import { useTheme } from '@/theme';
import { spacing } from '@/theme/tokens';

export interface SearchBarProps {
  onPress: () => void;
  testID?: string;
}

/** The "Where to?" bar floating over the map. A button: typing happens on the search screen. */
export function SearchBar({ onPress, testID }: SearchBarProps) {
  const { t } = useTranslation('drive');
  const theme = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={t('search.open')}
      testID={testID}
      haptic="selection"
      style={[styles.bar, cardSurface(theme, 'elevated'), theme.scheme === 'light' && { boxShadow: theme.shadows.raised }]}
    >
      <Icon name="search" size={22} color="primary" />
      <Text variant="headline" weight="600" color="textSecondary" numberOfLines={1} style={styles.label}>
        {t('search.placeholder')}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: 28,
  },
  label: { flex: 1 },
});
