import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Text, cardSurface } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';

/** Current speed in a round bubble. Hidden when there is no speed reading. */
export function SpeedBubble({ kmh }: { kmh: number | undefined }) {
  const { t } = useTranslation('common');
  const { t: td } = useTranslation('drive');
  const f = useFormat();
  const theme = useTheme();
  if (kmh === undefined) return null;
  const rounded = Math.max(0, Math.round(kmh));
  return (
    <View
      accessible
      accessibilityLabel={`${td('navigate.speed')}: ${f.speed(rounded)}`}
      style={[styles.bubble, cardSurface(theme, 'elevated'), theme.scheme === 'light' && { boxShadow: theme.shadows.raised }]}
      testID="speed-bubble"
    >
      <Text variant="headline" weight="800" tabular align="center" style={styles.number}>
        {f.number(rounded)}
      </Text>
      <Text variant="micro" color="textSecondary" align="center">
        {t('units.kmh', { value: '' }).trim()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  number: { lineHeight: 24 },
});
