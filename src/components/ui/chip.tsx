import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { radius } from '@/theme/tokens';

import { Icon, type IconSpec } from './icon';
import { toggleState } from './keyboard';
import { PressableScale } from './pressable-scale';
import { Text } from './text';
import { toneColors, type Tone } from './tones';

export interface ChipProps {
  label: string;
  /**
   * Filter/choice chips: on or off (on shows a check). Screen readers hear the state ("selected" on
   * iOS and Android, a pressed toggle button on web). Leave it out for an action chip ("Home").
   */
  selected?: boolean;
  /** Makes it pressable; without it the chip is a static status label. */
  onPress?: () => void;
  icon?: IconSpec;
  tone?: Tone;
  /** md 40 (touch target 48 with hit slop), sm 28. */
  size?: 'sm' | 'md';
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function Chip({ label, selected, onPress, icon, tone, size = 'md', disabled = false, testID, style }: ChipProps) {
  const theme = useTheme();
  const c = theme.colors;
  const interactive = onPress != null;
  const toned = toneColors(theme, tone ?? (interactive ? 'primary' : 'neutral'));

  const bg = interactive ? (selected ? toned.soft : c.surface) : toned.soft;
  const fg = interactive ? (selected ? toned.onSoft : c.text) : toned.onSoft;
  const borderColor = interactive ? (selected ? toned.onSoft : c.border) : 'transparent';
  const small = size === 'sm';
  const on = selected === true;
  const leadingIcon: IconSpec | undefined = interactive && on ? { name: 'checkmark' } : icon;

  const content = (
    <>
      {leadingIcon && <Icon {...leadingIcon} size={small ? 14 : 18} color={fg} />}
      <Text
        variant={small ? 'caption' : 'callout'}
        weight={small || on ? '600' : '500'}
        numberOfLines={1}
        style={{ color: fg }}
        maxFontSizeMultiplier={1.3}
      >
        {label}
      </Text>
    </>
  );

  const shape = [
    styles.base,
    small ? styles.sm : styles.md,
    { backgroundColor: bg, borderColor, gap: small ? theme.spacing.xxs : theme.spacing.xxs + 2 },
    disabled && styles.disabled,
    style,
  ];

  if (!interactive) {
    return (
      <View style={shape} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      haptic="selection"
      hitSlop={small ? 10 : 4}
      accessibilityLabel={label}
      {...toggleState(selected)}
      testID={testID}
      style={shape}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.pill,
  },
  md: { height: 40, paddingHorizontal: 14 },
  sm: { height: 28, paddingHorizontal: 10 },
  disabled: { opacity: 0.4 },
});
