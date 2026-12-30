import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { radius as radii, spacing } from '@/theme/tokens';

export interface SkeletonProps {
  width?: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** A soft pulsing placeholder block (static with Reduce Motion). */
export function Skeleton({ width = '100%', height, radius = radii.sm, style }: SkeletonProps) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) return;
    pulse.set(withRepeat(withTiming(0.55, { duration: 850, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(pulse);
  }, [reduceMotion, pulse]);

  const animated = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: theme.colors.surfaceAlt }, animated, style]}
    />
  );
}

export interface SkeletonListProps {
  rows?: number;
  /** Round avatar placeholder at the start of each row. */
  avatar?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Loading state for lists: rows of avatar + two lines. */
export function SkeletonList({ rows = 4, avatar = false, style }: SkeletonListProps) {
  const { t } = useTranslation('common');
  return (
    <View style={[styles.list, style]} accessible accessibilityRole="progressbar" accessibilityLabel={t('states.loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={styles.row}>
          {avatar && <Skeleton width={44} height={44} radius={22} />}
          <View style={styles.lines}>
            <Skeleton width={i % 2 === 0 ? '72%' : '58%'} height={14} />
            <Skeleton width={i % 2 === 0 ? '44%' : '36%'} height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lines: { flex: 1, gap: spacing.xs },
});
