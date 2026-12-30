import type { ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type Theme } from '@/theme';
import type { SpacingKey } from '@/theme/tokens';

import { webKeyDown } from './keyboard';
import { PressableScale } from './pressable-scale';

export type CardVariant = 'elevated' | 'outlined' | 'filled';

export interface CardProps {
  children?: ReactNode;
  variant?: CardVariant;
  padding?: SpacingKey;
  onPress?: () => void;
  /**
   * The pressable card opens a screen and holds buttons of its own. On web it is then a link, opened with
   * Enter: a <button> may not hold buttons.
   */
  holdsButtons?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Light theme lifts cards with a soft shadow; dark theme uses a 1 px border instead (SPEC §6.3). */
export function cardSurface(theme: Theme, variant: CardVariant): ViewStyle {
  const c = theme.colors;
  switch (variant) {
    case 'elevated':
      return theme.scheme === 'light'
        ? { backgroundColor: c.surface, boxShadow: theme.shadows.floating }
        : { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border };
    case 'outlined':
      return { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border };
    case 'filled':
      return { backgroundColor: c.surfaceAlt };
  }
}

export function Card({
  children,
  variant = 'elevated',
  padding = 'md',
  onPress,
  holdsButtons = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
}: CardProps) {
  const theme = useTheme();
  const base: ViewStyle = { ...cardSurface(theme, variant), borderRadius: theme.radius.lg, padding: theme.spacing[padding] };

  if (onPress) {
    const isLink = holdsButtons && Platform.OS === 'web';
    // react-native-web leaves Enter on a link to the browser, which only follows a real <a>. The buttons
    // inside keep their keys to themselves.
    const openWithEnter = webKeyDown((key, repeat) => {
      if (key !== 'Enter') return false;
      if (!repeat) onPress();
      return true;
    });
    return (
      <PressableScale
        onPress={onPress}
        role={isLink ? 'link' : undefined}
        onKeyDown={isLink ? openWithEnter : undefined}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        testID={testID}
        style={[base, style]}
      >
        {children}
      </PressableScale>
    );
  }
  return (
    <View style={[base, style]} testID={testID} accessibilityLabel={accessibilityLabel}>
      {children}
    </View>
  );
}
