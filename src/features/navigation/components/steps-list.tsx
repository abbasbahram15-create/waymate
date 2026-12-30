import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Divider, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { Route } from '@/services/types';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

import { instructionFor } from '../engine/instructions';
import { maneuverIcon } from '../engine/maneuvers';
import { ManeuverIcon } from './maneuver-icon';
import { translateInstruction } from './translate-instruction';

/** All the turns of a route, in order, with the distance of each. */
export function StepsList({ route }: { route: Route }) {
  const { t } = useTranslation('drive');
  const f = useFormat();
  const theme = useTheme();
  if (route.steps.length === 0) {
    return (
      <Text variant="body" color="textSecondary" style={styles.empty}>
        {t('preview.stepsEmpty')}
      </Text>
    );
  }
  return (
    <View testID="steps-list">
      {route.steps.map((step, i) => {
        const spec = maneuverIcon(step.maneuver);
        const text = translateInstruction(instructionFor(step));
        return (
          <View key={step.id}>
            {i > 0 ? <Divider /> : null}
            <View style={styles.row} accessible accessibilityLabel={f.join([text, step.distanceM > 0 ? f.distance(step.distanceM) : null])}>
              <View style={[styles.icon, { backgroundColor: theme.colors.primary }]}>
                <ManeuverIcon icon={spec.icon} exit={spec.exit} size={32} />
              </View>
              <Text variant="body" weight="500" style={styles.text}>
                {text}
              </Text>
              {step.distanceM > 0 ? (
                <Text variant="callout" color="textSecondary" tabular>
                  {f.distance(step.distanceM)}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 64, paddingVertical: spacing.xs },
  icon: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  empty: { paddingVertical: spacing.lg },
});
