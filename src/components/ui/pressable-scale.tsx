import { useState } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { css, cubicBezier, useReducedMotion } from 'react-native-reanimated';

import { motion } from '@/theme/tokens';
import { haptic, type HapticKind } from '@/utils/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** Haptic on press (default light); `false` for none. */
  haptic?: HapticKind | false;
  /** Scale while pressed (default 0.97). */
  pressedScale?: number;
}

/**
 * The press feedback used across the app: a 120 ms ease-out scale to 0.97 and a light haptic.
 * With Reduce Motion on, it dims slightly instead of scaling.
 */
export function PressableScale({
  style,
  haptic: kind = 'light',
  pressedScale = motion.pressScale,
  onPressIn,
  onPressOut,
  onPress,
  accessibilityRole = 'button',
  ...rest
}: PressableScaleProps) {
  const reduceMotion = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const pressedStyle = reduceMotion ? styles.dimmed : { transform: [{ scale: pressedScale }] };

  return (
    <AnimatedPressable
      accessibilityRole={accessibilityRole}
      {...rest}
      onPressIn={(e) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (kind) haptic(kind);
        onPress?.(e);
      }}
      style={[styles.base, style, pressed && pressedStyle]}
    />
  );
}

const styles = css.create({
  base: {
    transitionProperty: ['transform', 'opacity'],
    transitionDuration: 120,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  dimmed: { opacity: 0.8 },
});
