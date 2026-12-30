/**
 * The turn arrows: a custom SVG set with thick rounded strokes. Never mirrored in right-to-left layouts:
 * a left turn is always drawn to the left, so the shapes are drawn out per direction (no scaleX).
 */
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Polyline } from 'react-native-svg';

import { Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { palette } from '@/theme/tokens';

import type { ManeuverIconName } from '../engine/maneuvers';

export interface ManeuverIconProps {
  icon: ManeuverIconName;
  /** Roundabout exit number, shown on a badge. */
  exit?: number;
  size?: number;
  /** Stroke colour (default white, for the lapis banner). */
  color?: string;
  /** Colour behind the exit badge's number (default lapis). */
  badgeTextColor?: string;
  testID?: string;
}

interface Shape {
  /** Open paths drawn at full strength. */
  main: string[];
  /** Arrow head, a polyline of points. */
  head?: string;
  /** Paths drawn dimmed: the roads you do not take. */
  dim?: string[];
  /** Filled dot (start) and filled circle (arrive). */
  dot?: { cx: number; cy: number; r: number };
}

/** Everything is drawn in a 48 × 48 box. */
const SHAPES: Record<ManeuverIconName, Shape> = {
  depart: { main: ['M24 36 V13'], head: '14 22 24 12 34 22', dot: { cx: 24, cy: 41, r: 3.5 } },
  straight: { main: ['M24 42 V12'], head: '13 23 24 12 35 23' },
  'turn-right': { main: ['M14 42 V25 Q14 16 23 16 H35'], head: '28 8 36 16 28 24' },
  'turn-left': { main: ['M34 42 V25 Q34 16 25 16 H13'], head: '20 8 12 16 20 24' },
  'turn-slight-right': { main: ['M18 42 V31 Q18 27 21 24 L32 14'], head: '22 14 33 13 32 24' },
  'turn-slight-left': { main: ['M30 42 V31 Q30 27 27 24 L16 14'], head: '26 14 15 13 16 24' },
  'turn-sharp-right': { main: ['M13 42 V18 Q13 14 17 16 L33 30'], head: '33 20 34 31 23 32' },
  'turn-sharp-left': { main: ['M35 42 V18 Q35 14 31 16 L15 30'], head: '15 20 14 31 25 32' },
  uturn: { main: ['M31 42 V21 A8 8 0 0 0 15 21 V34'], head: '8 27 15 35 22 27' },
  roundabout: { main: ['M22 43 V35', 'M22 35 A9 9 0 1 1 28.4 30.4'], head: '30 11 37 11 37 18' },
  'merge-right': { main: ['M31 42 V11'], head: '21 20 31 10 41 20', dim: ['M14 42 V35 Q14 31 17 28 L28 20'] },
  'merge-left': { main: ['M17 42 V11'], head: '7 20 17 10 27 20', dim: ['M34 42 V35 Q34 31 31 28 L20 20'] },
  'fork-right': { main: ['M20 42 V32 Q20 27 25 22 L34 13'], head: '25 12 35 12 35 22', dim: ['M20 32 V12'] },
  'fork-left': { main: ['M28 42 V32 Q28 27 23 22 L14 13'], head: '23 12 13 12 13 22', dim: ['M28 32 V12'] },
  'ramp-right': { main: ['M16 42 V32 Q16 25 24 20 L34 13'], head: '26 12 35 12 35 21', dim: ['M16 32 V11'] },
  'ramp-left': { main: ['M32 42 V32 Q32 25 24 20 L14 13'], head: '22 12 13 12 13 21', dim: ['M32 32 V11'] },
  arrive: { main: ['M24 43 C24 43 11 31 11 21 A13 13 0 0 1 37 21 C37 31 24 43 24 43 Z'] },
};

const STROKE = 6;

export function ManeuverIcon({ icon, exit, size = 48, color = palette.dark.onPrimary, badgeTextColor = palette.light.primary, testID }: ManeuverIconProps) {
  const f = useFormat();
  const shape = SHAPES[icon];
  const common = { stroke: color, strokeWidth: STROKE, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <View style={{ width: size, height: size }} testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 48 48">
        {shape.dim?.map((d) => <Path key={d} d={d} {...common} opacity={0.4} />)}
        {shape.main.map((d) => <Path key={d} d={d} {...common} />)}
        {shape.head ? <Polyline points={shape.head} {...common} /> : null}
        {shape.dot ? <Circle cx={shape.dot.cx} cy={shape.dot.cy} r={shape.dot.r} fill={color} /> : null}
        {icon === 'arrive' ? <Circle cx={24} cy={21} r={5} fill={color} /> : null}
      </Svg>
      {icon === 'roundabout' && exit !== undefined ? (
        <View style={[styles.badge, { backgroundColor: color, width: size * 0.42, height: size * 0.42, borderRadius: size * 0.21 }]}>
          <Text variant="caption" weight="800" style={{ color: badgeTextColor, fontSize: size * 0.26, lineHeight: size * 0.36 }} allowFontScaling={false}>
            {f.number(exit)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Physical position on purpose: the drawing is never mirrored, so the badge stays beside the exit arrow.
  badge: { position: 'absolute', left: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
