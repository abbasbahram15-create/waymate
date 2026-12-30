import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { mix } from '@/theme/color';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Text } from './text';

export interface SectionHeaderProps {
  title: string;
  action?: { label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
}

export function SectionHeader({ title, action, style }: SectionHeaderProps) {
  const theme = useTheme();
  const link = theme.scheme === 'light' ? theme.colors.primary : mix(theme.colors.primary, theme.colors.text, 0.4);
  return (
    <View style={[styles.row, style]}>
      <Text variant="headline" accessibilityRole="header" style={styles.title} numberOfLines={2}>
        {title}
      </Text>
      {action && (
        <Pressable
          onPress={() => {
            haptic('selection');
            action.onPress();
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text variant="callout" weight="600" style={{ color: link }}>
            {action.label}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  title: { flex: 1 },
  action: { minHeight: 32, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
