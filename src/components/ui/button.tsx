import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type Theme } from '@/theme';
import { mix } from '@/theme/color';

import { Icon, type IconSpec } from './icon';
import { PressableScale } from './pressable-scale';
import { Text } from './text';
import { toneColors } from './tones';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'danger' | 'ghost';
export type ButtonSize = 'lg' | 'md' | 'sm';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  /** Height: lg 56, md 48, sm 36. */
  size?: ButtonSize;
  icon?: IconSpec;
  iconPosition?: 'start' | 'end';
  /** Flip the icon in right-to-left layouts (arrows). */
  iconFlipInRTL?: boolean;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  testID?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const HEIGHT: Record<ButtonSize, number> = { lg: 56, md: 48, sm: 36 };
const ICON_SIZE: Record<ButtonSize, number> = { lg: 22, md: 20, sm: 18 };

function variantColors(theme: Theme, variant: ButtonVariant): { bg: string; fg: string; border?: string } {
  const c = theme.colors;
  switch (variant) {
    case 'primary':
      return { bg: c.primary, fg: c.onPrimary };
    case 'secondary':
      return { bg: c.primarySoft, fg: toneColors(theme, 'primary').onSoft };
    case 'tertiary':
      return { bg: c.surface, fg: c.text, border: c.border };
    case 'accent':
      return { bg: c.accent, fg: c.onAccent };
    case 'danger': {
      const danger = toneColors(theme, 'danger');
      return { bg: danger.solid, fg: danger.onSolid };
    }
    case 'ghost':
      return { bg: 'transparent', fg: theme.scheme === 'light' ? c.primary : mix(c.primary, c.text, 0.4) };
  }
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  iconPosition = 'start',
  iconFlipInRTL,
  loading = false,
  disabled = false,
  fullWidth = false,
  testID,
  accessibilityHint,
  style,
}: ButtonProps) {
  const theme = useTheme();
  const { bg, fg, border } = variantColors(theme, variant);
  const inactive = disabled || loading;
  const iconNode = icon ? <Icon {...icon} size={ICON_SIZE[size]} color={fg} flipInRTL={iconFlipInRTL} /> : null;

  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      haptic={variant === 'danger' ? 'medium' : 'light'}
      testID={testID}
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      aria-busy={loading}
      hitSlop={size === 'sm' ? 6 : undefined}
      style={[
        styles.base,
        {
          height: HEIGHT[size],
          paddingHorizontal: size === 'sm' ? theme.spacing.sm : theme.spacing.xl,
          borderRadius: size === 'sm' ? theme.radius.md : theme.radius.lg,
          backgroundColor: bg,
        },
        border ? { borderWidth: 1, borderColor: border } : null,
        fullWidth ? styles.fullWidth : styles.hug,
        disabled && !loading && styles.disabled,
        style,
      ]}
    >
      <View style={[styles.content, { gap: size === 'sm' ? theme.spacing.xxs + 2 : theme.spacing.xs }, loading && styles.hidden]}>
        {iconPosition === 'start' && iconNode}
        <Text
          variant={size === 'sm' ? 'callout' : 'bodyStrong'}
          weight={size === 'sm' ? '600' : undefined}
          numberOfLines={1}
          style={{ color: fg }}
          maxFontSizeMultiplier={1.3}
        >
          {title}
        </Text>
        {iconPosition === 'end' && iconNode}
      </View>
      {loading && (
        <View style={styles.spinner}>
          <ActivityIndicator size="small" color={fg} />
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullWidth: { alignSelf: 'stretch' },
  hug: { alignSelf: 'flex-start' },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
  },
  hidden: { opacity: 0 },
  spinner: {
    ...StyleSheet.absoluteFill,
    pointerEvents: 'none',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
});
