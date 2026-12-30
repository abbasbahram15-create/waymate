import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { radius } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Icon, type IconSpec } from './icon';
import { HANDLES_KEYS, indexAfterMove, isSpaceKey, listMoveForKey, webKeyDown } from './keyboard';
import { RovingPressable, useRovingFocus } from './roving-focus';
import { Text } from './text';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconSpec;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange(value: T): void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

const PADDING = 4;
const HEIGHT = 48;
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

/**
 * Equal-width segments with a sliding thumb (mirrors in right-to-left layouts): a tab list. On web the
 * selected segment is the group's one Tab stop; the arrow keys (following the screen), Home and End
 * select and focus another segment, and Space or Enter selects the focused one.
 */
export function SegmentedControl<T extends string>({ options, value, onChange, testID, style }: SegmentedControlProps<T>) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const segment = options.length > 0 ? Math.max(0, (trackWidth - PADDING * 2) / options.length) : 0;
  const target = (theme.isRTL ? -1 : 1) * index * segment;

  const offset = useSharedValue(0);
  const ready = useSharedValue(false);
  useEffect(() => {
    if (segment === 0) return;
    if (!ready.get() || reduceMotion) {
      offset.set(target);
      ready.set(true);
    } else {
      offset.set(withTiming(target, { duration: 250, easing: EASE_IN_OUT }));
    }
  }, [target, segment, reduceMotion, offset, ready]);

  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));

  // Web keyboard: the focus moves with the selection.
  const { moveFocus, focusRequestFor } = useRovingFocus();
  const select = (next: number, focus: boolean) => {
    const option = options[next];
    if (!option) return;
    if (focus) moveFocus(next);
    if (option.value === value) return;
    haptic('selection');
    onChange(option.value);
  };

  const onLayout = (e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width);
  const thumb =
    theme.scheme === 'light'
      ? { backgroundColor: theme.colors.surface, boxShadow: theme.shadows.floating }
      : { backgroundColor: theme.colors.border };

  return (
    <View
      onLayout={onLayout}
      accessibilityRole="tablist"
      testID={testID}
      style={[styles.track, { backgroundColor: theme.colors.surfaceAlt }, style]}
    >
      {segment > 0 && (
        <Animated.View style={[styles.thumb, thumb, { width: segment }, thumbStyle]} />
      )}
      {options.map((option, i) => {
        const selected = option.value === value;
        const color = selected ? theme.colors.text : theme.colors.textSecondary;
        return (
          <RovingPressable
            key={option.value}
            focusRequest={focusRequestFor(i)}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            aria-selected={selected}
            tabIndex={HANDLES_KEYS ? (i === index ? 0 : -1) : undefined}
            onPress={() => select(i, false)}
            onKeyDown={webKeyDown((key) => {
              if (isSpaceKey(key)) {
                select(i, false);
                return true;
              }
              const move = listMoveForKey(key, theme.isRTL, 'horizontal');
              if (!move) return false;
              select(indexAfterMove(move, i, options.length), true);
              return true;
            })}
            style={styles.segment}
          >
            {option.icon && <Icon {...option.icon} size={18} color={color} />}
            <Text variant="callout" weight={selected ? '700' : '500'} numberOfLines={1} style={{ color }} maxFontSizeMultiplier={1.3}>
              {option.label}
            </Text>
          </RovingPressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    height: HEIGHT,
    padding: PADDING,
    borderRadius: radius.pill,
  },
  thumb: {
    pointerEvents: 'none',
    position: 'absolute',
    top: PADDING,
    bottom: PADDING,
    start: PADDING,
    borderRadius: radius.pill,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    // Shapes the web focus ring like the thumb.
    borderRadius: radius.pill,
  },
});
