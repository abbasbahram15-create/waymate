import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, FloatingPanel, IconButton, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { spacing } from '@/theme/tokens';

import { ReportButton } from './report-button';

export interface NavBottomBarProps {
  /** When the driver will arrive. */
  eta: Date;
  durationRemainingS: number;
  distanceRemainingM: number;
  /** "Pickups 1 of 3" for a driver's trip. */
  pickups?: { done: number; total: number };
  overview: boolean;
  onToggleOverview: () => void;
  onReport: () => void;
  onEnd: () => void;
}

/** Arrival time (large), minutes and kilometres left, overview, Report (saffron) and End. */
export function NavBottomBar({ eta, durationRemainingS, distanceRemainingM, pickups, overview, onToggleOverview, onReport, onEnd }: NavBottomBarProps) {
  const { t } = useTranslation('drive');
  const f = useFormat();
  return (
    <FloatingPanel position="bottom" style={styles.panel} testID="nav-bottom-bar">
      <View style={styles.eta} accessible accessibilityLabel={`${t('navigate.arrival')} ${f.clock(eta)}, ${f.join([f.duration(durationRemainingS), f.distance(distanceRemainingM)])}`}>
        <Text variant="title" weight="800" tabular numberOfLines={1} adjustsFontSizeToFit testID="nav-eta">
          {f.clock(eta)}
        </Text>
        <Text variant="callout" color="textSecondary" numberOfLines={1}>
          {f.join([f.duration(durationRemainingS), f.distance(distanceRemainingM)])}
        </Text>
        {pickups ? (
          <Text variant="caption" weight="600" color="primary" numberOfLines={1}>
            {t('navigate.pickups', { done: f.number(pickups.done), total: f.number(pickups.total) })}
          </Text>
        ) : null}
      </View>
      <IconButton
        icon={{ name: overview ? 'navigate' : 'map-outline' }}
        variant="tonal"
        size="lg"
        selected={overview}
        onPress={onToggleOverview}
        accessibilityLabel={t('navigate.overview')}
        testID="nav-overview"
      />
      <ReportButton compact onPress={onReport} testID="nav-report" />
      <Button title={t('navigate.end')} onPress={onEnd} variant="danger" size="lg" testID="nav-end" />
    </FloatingPanel>
  );
}

const styles = StyleSheet.create({
  panel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.sm, paddingStart: spacing.md },
  eta: { flex: 1, minWidth: 0 },
});
