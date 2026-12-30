import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { useTheme } from '@/theme';
import type { ColorTokens } from '@/theme/tokens';

export type IonIconName = ComponentProps<typeof Ionicons>['name'];
export type MciIconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Ionicons for UI, MaterialCommunityIcons (`set: 'mci'`) for road things (police-badge, traffic-cone…). */
export type IconSpec = { name: IonIconName; set?: 'ion' } | { name: MciIconName; set: 'mci' };

export type IconProps = IconSpec & {
  size?: number;
  /** A theme colour name or any colour string (e.g. a report colour). Defaults to `text`. */
  color?: keyof ColorTokens | (string & {});
  /** Mirror in right-to-left layouts (back/forward chevrons and arrows only; never map or turn arrows). */
  flipInRTL?: boolean;
  style?: StyleProp<TextStyle>;
  /** Icons are decorative unless they carry a label. */
  accessibilityLabel?: string;
  testID?: string;
};

function isColorToken(colors: ColorTokens, value: string): value is keyof ColorTokens {
  return Object.prototype.hasOwnProperty.call(colors, value);
}

export function Icon({ size = 24, color = 'text', flipInRTL, style, accessibilityLabel, testID, ...spec }: IconProps) {
  const theme = useTheme();
  const resolved = isColorToken(theme.colors, color) ? theme.colors[color] : color;
  const iconStyle = [flipInRTL && theme.isRTL && styles.flipped, style];
  const a11y = accessibilityLabel
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel }
    : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true };

  if (spec.set === 'mci') {
    return <MaterialCommunityIcons name={spec.name} size={size} color={resolved} style={iconStyle} testID={testID} {...a11y} />;
  }
  return <Ionicons name={spec.name} size={size} color={resolved} style={iconStyle} testID={testID} {...a11y} />;
}

/** Icon fonts to preload with `useFonts` (avoids a blank first frame on web). */
export const ICON_FONTS = { ...Ionicons.font, ...MaterialCommunityIcons.font };

const styles = StyleSheet.create({
  flipped: { transform: [{ scaleX: -1 }] },
});
