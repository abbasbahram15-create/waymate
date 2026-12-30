import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Card, Icon, ProgressBar, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { levelForPoints, LEVELS } from '@/services/rules/reputation';
import { useTheme } from '@/theme';
import { spacing } from '@/theme/tokens';

export function ReputationCard({ points }: { points: number }) {
  const { t } = useTranslation('profile');
  const f = useFormat();
  const theme = useTheme();
  const info = levelForPoints(points);
  const next = info.nextMin === null ? null : LEVELS.find((l) => l.min === info.nextMin);
  const levelName = t(`reputation.level.${info.level}`);

  return (
    <Card variant="elevated" padding="lg" testID="reputation-card">
      <View style={styles.top}>
        <View style={[styles.badge, { backgroundColor: theme.colors.accent }]}>
          <Icon name="ribbon" size={26} color="onAccent" />
        </View>
        <View style={styles.text}>
          <Text variant="caption" color="textSecondary">
            {t('reputation.title')}
          </Text>
          <Text variant="headline">{levelName}</Text>
        </View>
        <Text variant="callout" weight="700" color="textSecondary" tabular>
          {t('reputation.points', { points: f.number(points) })}
        </Text>
      </View>
      <ProgressBar value={info.progress} tone="accent" height={10} accessibilityLabel={t('reputation.title')} style={styles.bar} />
      <Text variant="caption" color="textSecondary">
        {next ? t('reputation.next', { level: t(`reputation.level.${next.level}`), points: f.number(next.min) }) : t('reputation.top')}
      </Text>
      <Text variant="caption" color="textTertiary" style={styles.about}>
        {t('reputation.about')}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badge: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  bar: { marginTop: spacing.md, marginBottom: spacing.xs },
  about: { marginTop: spacing.xxs },
});
