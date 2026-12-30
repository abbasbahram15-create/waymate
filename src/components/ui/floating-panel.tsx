import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeInDown, FadeInUp, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { layout, radius, spacing } from '@/theme/tokens';

import { cardSurface } from './card';

export interface FloatingPanelProps {
  /** Pinned under the status bar (`top`) or above the home indicator (`bottom`). */
  position: 'top' | 'bottom';
  children?: ReactNode;
  /** Extra distance from the edge (e.g. above a tab bar). */
  offset?: number;
  /** The card's own style (padding, gap); its position comes from `position` and `offset`. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER_TOP = FadeInUp.duration(250).easing(EASE_OUT);
const ENTER_BOTTOM = FadeInDown.duration(250).easing(EASE_OUT);
const EXIT_TOP = FadeOutUp.duration(200).easing(EASE_OUT);
const EXIT_BOTTOM = FadeOutDown.duration(200).easing(EASE_OUT);

/**
 * A card floating over the map (instructions, alerts, route summary): full width on phones, centred at
 * the content width on wider screens. Touches beside the card reach the map.
 */
export function FloatingPanel({ position, children, offset = 0, style, testID }: FloatingPanelProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const edge = position === 'top' ? { top: insets.top + spacing.sm + offset } : { bottom: insets.bottom + spacing.sm + offset };

  return (
    // A full-width row centres the card: an absolute view with both side insets ignores `alignSelf`.
    <Animated.View
      entering={position === 'top' ? ENTER_TOP : ENTER_BOTTOM}
      exiting={position === 'top' ? EXIT_TOP : EXIT_BOTTOM}
      style={[styles.row, edge]}
    >
      <View
        testID={testID}
        style={[styles.panel, cardSurface(theme, 'elevated'), theme.scheme === 'light' && { boxShadow: theme.shadows.raised }, style]}
      >
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    start: spacing.sm,
    end: spacing.sm,
    alignItems: 'center',
    pointerEvents: 'box-none',
  },
  panel: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    borderRadius: radius.xl,
    padding: spacing.md,
  },
});
