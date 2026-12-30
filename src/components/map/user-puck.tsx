import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';

import { forceLTR } from '@/theme';
import { palette, type ColorScheme } from '@/theme/tokens';

export interface UserPuckProps {
  /** `navigating` is the larger arrow used during turn-by-turn. */
  mode?: 'default' | 'navigating';
  /**
   * Degrees clockwise the heading cone / arrow points, relative to the puck's own "up". Omit when the
   * heading is unknown (no cone; the navigation arrow points up). <AppMap> passes 0 and rotates the marker.
   */
  heading?: number;
  colorScheme?: ColorScheme;
}

/** Box sizes in points. The puck is centred on its coordinate (anchor 0.5, 0.5). */
export const USER_PUCK_SIZE = { default: 48, navigating: 56 } as const;

const WHITE = palette.light.surface;
const INK = palette.light.text;

/**
 * The user's own location. The app always draws this itself (never the platform's blue dot) so a
 * simulated demo drive looks exactly like real GPS.
 */
export function UserPuck({ mode = 'default', heading, colorScheme = 'light' }: UserPuckProps) {
  const gradientId = `wm-puck-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const primary = palette[colorScheme].primary;
  const size = USER_PUCK_SIZE[mode];

  if (mode === 'navigating') {
    return (
      <View style={[styles.root, { width: size, height: size }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width={size} height={size} viewBox="0 0 56 56">
          <Circle cx={28} cy={28} r={26} fill={primary} fillOpacity={0.14} />
          <Circle cx={28} cy={28} r={20.5} fill={WHITE} stroke={INK} strokeOpacity={0.16} strokeWidth={1.5} />
          <G transform={`rotate(${heading ?? 0} 28 28)`}>
            <Path d="M28 11.5L39.5 40L28 33.8L16.5 40Z" fill={primary} stroke={primary} strokeWidth={1.5} strokeLinejoin="round" />
          </G>
        </Svg>
      </View>
    );
  }

  return (
    <View style={[styles.root, { width: size, height: size }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Defs>
          <RadialGradient id={gradientId} cx={24} cy={24} r={23} fx={24} fy={24} gradientUnits="userSpaceOnUse">
            <Stop offset="0.2" stopColor={primary} stopOpacity={0.5} />
            <Stop offset="1" stopColor={primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        {heading !== undefined ? (
          <G transform={`rotate(${heading} 24 24)`}>
            <Path d="M24 24L12.5 4.1A23 23 0 0 1 35.5 4.1Z" fill={`url(#${gradientId})`} />
          </G>
        ) : null}
        <Circle cx={24} cy={24} r={13} fill={primary} fillOpacity={0.16} />
        <Circle cx={24} cy={24} r={10.6} fill={INK} fillOpacity={0.16} />
        <Circle cx={24} cy={24} r={8} fill={primary} stroke={WHITE} strokeWidth={3} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  root: forceLTR.style,
});
