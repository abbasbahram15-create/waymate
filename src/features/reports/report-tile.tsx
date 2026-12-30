import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import type { ReportType } from '@/services/types';
import { useTheme } from '@/theme';
import { onReportColors, radius, reportColors, spacing } from '@/theme/tokens';

import { ReportGlyph } from './report-icons';

export interface ReportTileProps {
  type: ReportType;
  selected: boolean;
  onPress: () => void;
}

/** One big, calm tile: coloured disc with the type's glyph, then its name. */
export function ReportTile({ type, selected, onPress }: ReportTileProps) {
  const { t } = useTranslation('reports');
  const theme = useTheme();
  const c = theme.colors;
  const label = t(`types.${type}`);
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={selected ? t('sheet.a11yTileSelected', { type: label }) : t('sheet.a11yTile', { type: label })}
      accessibilityState={{ selected }}
      testID={`report-tile-${type}`}
      style={[
        styles.tile,
        { backgroundColor: selected ? c.surfaceAlt : c.surface, borderColor: selected ? reportColors[type] : c.border, borderWidth: selected ? 2.5 : 1 },
      ]}
    >
      <View style={[styles.disc, { backgroundColor: reportColors[type] }]}>
        <ReportGlyph type={type} size={30} color={onReportColors[type]} />
      </View>
      <Text variant="callout" weight={selected ? '700' : '600'} align="center" numberOfLines={2}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexBasis: '30%',
    flexGrow: 1,
    minHeight: 104,
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  disc: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
