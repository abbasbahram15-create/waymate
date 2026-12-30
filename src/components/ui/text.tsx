import { Text as RNText, StyleSheet, type TextProps as RNTextProps } from 'react-native';

import { useTheme } from '@/theme';
import type { ColorTokens, FontWeight, TypeVariant } from '@/theme/tokens';

export interface TextProps extends RNTextProps {
  variant?: TypeVariant;
  color?: keyof ColorTokens;
  weight?: FontWeight;
  /** Logical alignment: `start` is the right edge in Arabic and Kurdish. */
  align?: 'start' | 'center' | 'end';
  /** Equal-width digits for numbers that update in place (ETA, counters). */
  tabular?: boolean;
}

/** Large display sizes scale less with the system text size so they never overflow. */
const MAX_SCALE: Record<TypeVariant, number> = {
  display: 1.3,
  title: 1.4,
  headline: 1.6,
  body: 1.8,
  bodyStrong: 1.8,
  callout: 1.8,
  caption: 1.8,
  micro: 1.6,
  navNumber: 1.2,
};

export function Text({ variant = 'body', color = 'text', weight, align = 'start', tabular, style, ...rest }: TextProps) {
  const theme = useTheme();
  return (
    <RNText
      maxFontSizeMultiplier={MAX_SCALE[variant]}
      {...rest}
      style={[theme.textStyle(variant, weight), { color: theme.colors[color], textAlign: align, writingDirection: theme.isRTL ? 'rtl' : 'ltr' }, tabular && styles.tabular, style]}
    />
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
});
