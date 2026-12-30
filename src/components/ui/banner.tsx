import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Icon, type IconSpec } from './icon';
import { Text } from './text';
import { toneColors, type Tone } from './tones';

export interface BannerProps {
  message: string;
  title?: string;
  tone?: Tone;
  /** Defaults to an icon matching the tone. */
  icon?: IconSpec;
  action?: { label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const DEFAULT_ICON: Record<Tone, IconSpec> = {
  neutral: { name: 'information-circle' },
  primary: { name: 'information-circle' },
  accent: { name: 'star' },
  success: { name: 'checkmark-circle' },
  warning: { name: 'time' },
  danger: { name: 'alert-circle' },
};

/** Inline notice on a soft tinted background (offline, verification pending, trip cancelled). */
export function Banner({ message, title, tone = 'primary', icon, action, style, testID }: BannerProps) {
  const theme = useTheme();
  const colors = toneColors(theme, tone);
  return (
    <View
      testID={testID}
      accessibilityRole="summary"
      style={[styles.banner, { backgroundColor: colors.soft }, style]}
    >
      <Icon {...(icon ?? DEFAULT_ICON[tone])} size={22} color={colors.onSoft} />
      <View style={styles.text}>
        {title ? (
          <Text variant="callout" weight="700" style={{ color: colors.onSoft }}>
            {title}
          </Text>
        ) : null}
        <Text variant="callout" style={{ color: tone === 'neutral' ? theme.colors.text : colors.onSoft }}>
          {message}
        </Text>
        {action && (
          <Pressable
            onPress={() => {
              haptic('light');
              action.onPress();
            }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Text variant="callout" weight="700" style={{ color: colors.onSoft, textDecorationLine: 'underline' }}>
              {action.label}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
  },
  text: { flex: 1, gap: 2 },
  action: { alignSelf: 'flex-start', marginTop: spacing.xxs },
  pressed: { opacity: 0.6 },
});
