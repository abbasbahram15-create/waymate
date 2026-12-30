import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

function Dot({ index, still }: { index: number; still: boolean }) {
  const theme = useTheme();
  const lift = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    lift.value = withDelay(index * 140, withRepeat(withSequence(withTiming(1, { duration: 320 }), withTiming(0, { duration: 320 })), -1));
    return () => cancelAnimation(lift);
  }, [index, lift, still]);
  const style = useAnimatedStyle(() => ({ opacity: still ? 0.7 : 0.35 + lift.value * 0.65, transform: [{ translateY: still ? 0 : -3 * lift.value }] }));
  return <Animated.View style={[styles.dot, { backgroundColor: theme.colors.textSecondary }, style]} />;
}

/** Three softly bouncing dots in a "their" bubble; `name` is read by screen readers. */
export function TypingIndicator({ name }: { name?: string }) {
  const { t } = useTranslation('chat');
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  return (
    <View style={styles.row} accessible accessibilityLiveRegion="polite" accessibilityLabel={name ? t('typing.one', { name }) : t('typing.many')} testID="typing-indicator">
      <View style={[styles.bubble, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        {[0, 1, 2].map((i) => (
          <Dot key={i} index={i} still={reduceMotion} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, alignItems: 'flex-start' },
  bubble: { flexDirection: 'row', gap: 5, alignItems: 'center', height: 40, paddingHorizontal: 16, borderRadius: radius.xl, borderWidth: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
