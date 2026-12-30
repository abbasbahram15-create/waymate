import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';
import { layout, radius, spacing } from '@/theme/tokens';

export interface ReportButtonProps {
  /** Task R opens the report sheet here. */
  onPress: () => void;
  /** Round icon-only button (navigation bar); otherwise a labelled pill (Drive tab). */
  compact?: boolean;
  testID?: string;
}

/** The saffron "Report" button. One tap opens the report sheet (wired by Task R). */
export function ReportButton({ onPress, compact = false, testID }: ReportButtonProps) {
  const { t } = useTranslation('drive');
  const theme = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={compact ? t('navigate.report') : t('map.report')}
      accessibilityHint={t('map.reportHint')}
      testID={testID}
      haptic="medium"
      style={[
        compact ? styles.round : styles.pill,
        { backgroundColor: theme.colors.accent },
        theme.scheme === 'light' && { boxShadow: theme.shadows.raised },
      ]}
    >
      <Icon name="alert" set="mci" size={compact ? 28 : 26} color="onAccent" />
      {compact ? null : (
        <Text variant="bodyStrong" weight="800" color="onAccent">
          {t('map.report')}
        </Text>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  round: { flexShrink: 0, width: layout.navTouch, height: layout.navTouch, borderRadius: layout.navTouch / 2, alignItems: 'center', justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: layout.navTouch,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    flexShrink: 0,
  },
});
