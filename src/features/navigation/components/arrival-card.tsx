import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, FloatingPanel, IconButton, Illustration, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { spacing } from '@/theme/tokens';

export interface ArrivalCardProps {
  destinationName: string;
  tripSeconds: number;
  onDone: () => void;
}

/** "You've arrived": destination, trip time, a thumbs rating and one big Done. */
export function ArrivalCard({ destinationName, tripSeconds, onDone }: ArrivalCardProps) {
  const { t } = useTranslation('drive');
  const f = useFormat();
  const [rated, setRated] = useState<'good' | 'bad' | null>(null);
  return (
    <FloatingPanel position="bottom" style={styles.panel} testID="arrival-card">
      <View style={styles.head}>
        <Illustration name="arrived" size={72} />
        <View style={styles.text}>
          <Text variant="title" weight="800" accessibilityRole="header">
            {t('navigate.arrived')}
          </Text>
          <Text variant="body" weight="600" numberOfLines={2}>
            {destinationName}
          </Text>
          <Text variant="callout" color="textSecondary">
            {t('navigate.tripTime', { time: f.duration(tripSeconds) })}
          </Text>
        </View>
      </View>
      <View style={styles.rate}>
        <Text variant="callout" color="textSecondary" style={styles.rateLabel}>
          {rated ? t('navigate.rateThanks') : t('navigate.rate')}
        </Text>
        <IconButton
          icon={{ name: rated === 'good' ? 'thumbs-up' : 'thumbs-up-outline' }}
          variant="tonal"
          size="lg"
          selected={rated === 'good'}
          disabled={rated !== null}
          onPress={() => setRated('good')}
          accessibilityLabel={t('navigate.rateGood')}
          testID="rate-good"
        />
        <IconButton
          icon={{ name: rated === 'bad' ? 'thumbs-down' : 'thumbs-down-outline' }}
          variant="tonal"
          size="lg"
          selected={rated === 'bad'}
          disabled={rated !== null}
          onPress={() => setRated('bad')}
          accessibilityLabel={t('navigate.rateBad')}
          testID="rate-bad"
        />
      </View>
      <Button title={t('navigate.done')} onPress={onDone} size="lg" fullWidth testID="arrival-done" />
    </FloatingPanel>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md, padding: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, gap: 2 },
  rate: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rateLabel: { flex: 1 },
});
