import { StyleSheet, View } from 'react-native';

import type { Lane } from '@/services/types';
import { radius, spacing } from '@/theme/tokens';

import type { ManeuverIconName } from '../engine/maneuvers';
import { ManeuverIcon } from './maneuver-icon';

const INDICATION_ICON: Record<string, ManeuverIconName> = {
  left: 'turn-left',
  'slight left': 'turn-slight-left',
  'sharp left': 'turn-sharp-left',
  right: 'turn-right',
  'slight right': 'turn-slight-right',
  'sharp right': 'turn-sharp-right',
  straight: 'straight',
  uturn: 'uturn',
  none: 'straight',
};

/** The icon for a lane: the indication that leads on (if the lane is usable), else its first one. */
export function laneIcon(lane: Lane): ManeuverIconName {
  const first = lane.indications[0] ?? 'none';
  return INDICATION_ICON[first] ?? 'straight';
}

/** Lane arrows at the next maneuver: usable lanes are bright, the others are dimmed. */
export function LaneGuidance({ lanes }: { lanes: readonly Lane[] }) {
  if (lanes.length === 0) return null;
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="lane-guidance">
      {lanes.map((lane, i) => (
        <View key={i} style={[styles.lane, lane.valid ? styles.valid : styles.invalid]}>
          <ManeuverIcon icon={laneIcon(lane)} size={28} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xxs, paddingTop: spacing.xs },
  lane: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  valid: { backgroundColor: 'rgba(255,255,255,0.22)' },
  invalid: { opacity: 0.4 },
});
