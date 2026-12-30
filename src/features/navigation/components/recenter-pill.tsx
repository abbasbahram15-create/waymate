import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';
import { layout, radius, spacing } from '@/theme/tokens';

/** Shown after the driver pans the map: one tap puts the camera back on the car. */
export function RecenterPill({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation('drive');
  const theme = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={t('navigate.recenter')} testID="recenter-pill" style={[styles.pill, { backgroundColor: theme.colors.primary }]}>
      <Icon name="navigate" size={22} color="onPrimary" />
      <Text variant="bodyStrong" weight="700" color="onPrimary">
        {t('navigate.recenter')}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: layout.navTouch,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
  },
});
