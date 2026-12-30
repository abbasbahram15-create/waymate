import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { HazardReport } from '@/services/types';
import { useTheme } from '@/theme';
import { onReportColors, radius, reportColors, spacing } from '@/theme/tokens';

import { filterEnabledReports } from './report-format';
import { ReportGlyph } from './report-icons';

export interface AlertsAheadBannerProps {
  /** Reports on the route ahead, nearest first. */
  items: readonly { report: HazardReport; distanceM: number }[];
}

/** "Police ahead · 800 m": a quiet pill under the turn banner for the nearest report on the route. */
export function AlertsAheadBanner({ items }: AlertsAheadBannerProps) {
  const { t } = useTranslation('reports');
  const f = useFormat();
  const theme = useTheme();
  const visible = items.filter((i) => filterEnabledReports([i.report]).length > 0);
  const first = visible[0];
  if (!first) return null;
  const { report, distanceM } = first;
  const type = t(`types.${report.type}`);
  const distance = f.distance(distanceM, { approximate: true });
  const more = visible.length - 1;
  return (
    <View
      style={[styles.pill, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={t('alerts.a11y', { type, distance })}
      testID="alerts-ahead-banner"
    >
      <View style={[styles.disc, { backgroundColor: reportColors[report.type] }]}>
        <ReportGlyph type={report.type} size={20} color={onReportColors[report.type]} />
      </View>
      <Text variant="callout" weight="700" numberOfLines={1} style={styles.text}>
        {t('alerts.ahead', { type, distance })}
      </Text>
      {more > 0 ? (
        <Text variant="callout" color="textSecondary" weight="700">
          {t('alerts.more', { n: f.number(more) })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: spacing.xs,
    minHeight: 44,
    paddingVertical: 4,
    paddingStart: 6,
    paddingEnd: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    maxWidth: '100%',
  },
  disc: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  text: { flexShrink: 1 },
});
