import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Icon, type IconSpec } from './icon';
import { Text } from './text';
import { toneColors, type Tone } from './tones';

export interface ListItemProps {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  /** A "go deeper" chevron at the end (mirrored in right-to-left layouts). */
  chevron?: boolean;
  /** Red title for destructive rows (delete account, block). */
  destructive?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function ListItem({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  chevron = false,
  destructive = false,
  disabled = false,
  accessibilityHint,
  testID,
  style,
}: ListItemProps) {
  const theme = useTheme();
  const [pressed, setPressed] = useState(false);

  const body = (
    <>
      {leading != null && <View style={styles.leading}>{leading}</View>}
      <View style={styles.text}>
        <Text variant="body" weight="500" color={destructive ? 'danger' : 'text'} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="textSecondary" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing != null && <View style={styles.trailing}>{trailing}</View>}
      {chevron && <Icon name="chevron-forward" size={20} color="textTertiary" flipInRTL />}
    </>
  );

  const rowStyle = [styles.row, { minHeight: subtitle ? 64 : 56 }, pressed && { backgroundColor: theme.colors.surfaceAlt }, disabled && styles.disabled, style];

  if (!onPress) {
    return (
      <View style={rowStyle} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityHint={accessibilityHint}
      testID={testID}
      style={rowStyle}
    >
      {body}
    </Pressable>
  );
}

export interface IconTileProps {
  icon: IconSpec;
  tone?: Tone;
  size?: number;
}

/** A tinted rounded square holding an icon: the usual `leading` of settings rows. */
export function IconTile({ icon, tone = 'primary', size = 36 }: IconTileProps) {
  const theme = useTheme();
  const colors = toneColors(theme, tone);
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: Math.round(size * 0.3), backgroundColor: colors.soft }]}>
      <Icon {...icon} size={Math.round(size * 0.55)} color={colors.onSoft} />
    </View>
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
  leading: { alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  trailing: { alignItems: 'flex-end', justifyContent: 'center', flexShrink: 0, maxWidth: '45%' },
  tile: { alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
});
