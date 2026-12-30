import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type Theme } from '@/theme';

import { Badge } from './badge';
import { Icon, type IconSpec } from './icon';
import { toggleState } from './keyboard';
import { PressableScale } from './pressable-scale';
import { toneColors } from './tones';

export type IconButtonVariant = 'filled' | 'tonal' | 'plain' | 'floating';

export interface IconButtonProps {
  icon: IconSpec;
  onPress: () => void;
  /** Required: icon-only controls must say what they do. */
  accessibilityLabel: string;
  variant?: IconButtonVariant;
  /** md 48, lg 56 (navigation). */
  size?: 'md' | 'lg';
  /** Unread count shown at the top end corner. */
  badge?: number;
  /** Mirror the glyph in right-to-left layouts (back/forward arrows). */
  flipInRTL?: boolean;
  disabled?: boolean;
  /**
   * A toggle (map layers, follow mode): on or off, highlighted when on. Screen readers hear the state.
   * Leave it out for a plain button.
   */
  selected?: boolean;
  /** Web: `-1` leaves the button out of the Tab order (its group handles the keyboard, as in Stepper). */
  tabIndex?: 0 | -1;
  testID?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

function colorsFor(theme: Theme, variant: IconButtonVariant, selected: boolean): { bg: string; fg: string } {
  const c = theme.colors;
  switch (variant) {
    case 'filled':
      return { bg: c.primary, fg: c.onPrimary };
    case 'tonal':
      return selected ? { bg: c.primary, fg: c.onPrimary } : { bg: c.primarySoft, fg: toneColors(theme, 'primary').onSoft };
    case 'plain':
      return { bg: 'transparent', fg: selected ? c.primary : c.text };
    case 'floating':
      return { bg: c.mapControl, fg: selected ? c.primary : c.text };
  }
}

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'tonal',
  size = 'md',
  badge,
  flipInRTL,
  disabled = false,
  selected,
  tabIndex,
  testID,
  accessibilityHint,
  style,
}: IconButtonProps) {
  const theme = useTheme();
  const { bg, fg } = colorsFor(theme, variant, selected === true);
  const dimension = size === 'lg' ? theme.layout.navTouch : theme.layout.minTouch;
  const floating =
    variant === 'floating'
      ? theme.scheme === 'light'
        ? { boxShadow: theme.shadows.floating }
        : { borderWidth: 1, borderColor: theme.colors.border }
      : null;

  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      haptic="light"
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      {...toggleState(selected)}
      tabIndex={tabIndex}
      style={[
        styles.base,
        { width: dimension, height: dimension, borderRadius: dimension / 2, backgroundColor: bg },
        floating,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Icon {...icon} size={size === 'lg' ? 26 : 22} color={fg} flipInRTL={flipInRTL} />
      {badge != null && badge > 0 && (
        <View style={styles.badge}>
          <Badge label={badge} tone="danger" />
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 2, end: 0, pointerEvents: 'none' },
  disabled: { opacity: 0.4 },
});
