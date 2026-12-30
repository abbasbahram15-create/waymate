import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { radius } from '@/theme/tokens';

import { toneColors, type Tone } from './tones';

export interface ProgressBarProps {
  /** 0..1 */
  value: number;
  tone?: Tone;
  height?: number;
  /** What is progressing ("Upload"), for screen readers, which also hear the percentage. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export function ProgressBar({ value, tone = 'primary', height = 8, accessibilityLabel, style }: ProgressBarProps) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  const fill = useSharedValue(0);
  const target = clamped * width;

  useEffect(() => {
    fill.set(reduceMotion ? target : withTiming(target, { duration: 400, easing: EASE_OUT }));
  }, [target, reduceMotion, fill]);

  const fillStyle = useAnimatedStyle(() => ({ width: fill.get() }));
  const colors = toneColors(theme, tone);
  const track = tone === 'neutral' ? theme.colors.border : colors.soft;
  const bar = tone === 'neutral' ? theme.colors.textSecondary : colors.solid;

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: track }, style]}
    >
      <Animated.View style={[styles.fill, { borderRadius: height / 2, backgroundColor: bar }, fillStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: '100%', overflow: 'hidden', borderRadius: radius.pill },
  fill: { height: '100%' },
});
