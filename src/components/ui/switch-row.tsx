import { Platform, Pressable, StyleSheet, Switch, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { css, cubicBezier, useReducedMotion } from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { mix } from '@/theme/color';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { isSpaceKey, webKeyDown } from './keyboard';
import type { IconSpec } from './icon';
import { IconTile } from './list-item';
import { Text } from './text';

export interface SwitchRowProps {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange(value: boolean): void;
  icon?: IconSpec;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * A settings row with a switch; the whole row is the switch (one control for touch, screen readers
 * and the keyboard). iOS and Android draw the platform switch inside it; web draws the same switch
 * shape itself, because react-native-web's Switch is a second, unlabelled focusable checkbox. On web,
 * Space and Enter toggle the focused row.
 */
export function SwitchRow({ title, subtitle, value, onValueChange, icon, disabled = false, testID, style }: SwitchRowProps) {
  const theme = useTheme();
  const toggle = (next: boolean) => {
    if (disabled) return;
    haptic('selection');
    onValueChange(next);
  };
  const offTrack = theme.scheme === 'light' ? mix(theme.colors.border, theme.colors.textTertiary, 0.35) : theme.colors.border;

  return (
    <Pressable
      onPress={() => toggle(!value)}
      onKeyDown={webKeyDown((key, repeat) => {
        if (!isSpaceKey(key)) return false;
        if (!repeat) toggle(!value);
        return true;
      })}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      aria-checked={value}
      testID={testID}
      style={({ pressed }) => [styles.row, { minHeight: subtitle ? 64 : 56 }, pressed && { backgroundColor: theme.colors.surfaceAlt }, disabled && styles.disabled, style]}
    >
      {icon && <IconTile icon={icon} />}
      <View style={styles.text}>
        <Text variant="body" weight="500" numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="textSecondary" numberOfLines={3}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {Platform.OS === 'web' ? (
        <SwitchShape on={value} onColor={theme.colors.primary} offColor={offTrack} thumbColor={theme.colors.onPrimary} />
      ) : (
        <Switch
          value={value}
          onValueChange={toggle}
          disabled={disabled}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          trackColor={{ false: offTrack, true: theme.colors.primary }}
          thumbColor={theme.colors.onPrimary}
          ios_backgroundColor={offTrack}
        />
      )}
    </Pressable>
  );
}

const TRACK_WIDTH = 46;
const TRACK_HEIGHT = 28;
const THUMB_INSET = 3;
const THUMB_SIZE = TRACK_HEIGHT - THUMB_INSET * 2;
const THUMB_TRAVEL = TRACK_WIDTH - THUMB_SIZE - THUMB_INSET * 2;

/** Web: the switch as a picture (the row is the control). The thumb sits at the end when on. */
function SwitchShape({ on, onColor, offColor, thumbColor }: { on: boolean; onColor: string; offColor: string; thumbColor: string }) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const travel = on ? THUMB_TRAVEL * (theme.isRTL ? -1 : 1) : 0;
  return (
    <Animated.View style={[shape.track, !reduceMotion && shape.animated, { backgroundColor: on ? onColor : offColor }]}>
      <Animated.View style={[shape.thumb, !reduceMotion && shape.animated, { backgroundColor: thumbColor, transform: [{ translateX: travel }] }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  text: { flex: 1, gap: 2 },
  disabled: { opacity: 0.4 },
});

const shape = css.create({
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    padding: THUMB_INSET,
    flexDirection: 'row',
    flexShrink: 0,
    pointerEvents: 'none',
  },
  thumb: { width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_SIZE / 2 },
  animated: {
    transitionProperty: ['transform', 'backgroundColor'],
    transitionDuration: 180,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
});
