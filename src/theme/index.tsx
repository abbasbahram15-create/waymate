/**
 * Theme: colours for the active scheme, the type scale with the right script font, spacing and motion,
 * plus the layout direction. Read it with `useTheme()` inside `<ThemeProvider>`.
 *
 * - `scheme` follows `settings.theme`, or the system appearance when that is `'system'`.
 * - `textStyle()` uses Vazirmatn for Arabic and Kurdish (line height ×1.15) and Plus Jakarta Sans for
 *   English. Never set `fontWeight` next to it: each weight is its own font face.
 * - `isRTL` is the layout direction. Native: `I18nManager.isRTL` (changes after a reload). Web: the
 *   language; the provider wraps the app in a `dir` boundary so react-native-web resolves start/end.
 * - The provider also keeps i18next and `<html dir lang>` in step with the stored language.
 */
import { createContext, use, type ReactNode } from 'react';
import {
  I18nManager,
  Platform,
  StyleSheet,
  useColorScheme,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { isRTLLanguage, useLanguageSync } from '@/i18n/use-app-language';
import type { LanguageCode } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';

import {
  ARABIC_LINE_HEIGHT_FACTOR,
  fontFamilies,
  layout,
  motion,
  palette,
  radius,
  shadows,
  spacing,
  typeScale,
  type ColorScheme,
  type ColorTokens,
  type FontWeight,
  type TypeVariant,
} from './tokens';

export interface Theme {
  scheme: ColorScheme;
  colors: ColorTokens;
  spacing: typeof spacing;
  radius: typeof radius;
  layout: typeof layout;
  typeScale: typeof typeScale;
  motion: typeof motion;
  shadows: typeof shadows;
  /** Layout direction is right-to-left (Arabic, Kurdish). */
  isRTL: boolean;
  /** UI language; decides the script font. */
  language: LanguageCode;
  fontFamily(weight: FontWeight): string;
  textStyle(variant: TypeVariant, weight?: FontWeight): TextStyle;
}

const WEB_FALLBACK_FONTS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function buildTheme(scheme: ColorScheme, language: LanguageCode, isRTL: boolean): Theme {
  const arabicScript = language !== 'en';
  const primary = arabicScript ? fontFamilies.arabic : fontFamilies.latin;
  const secondary = arabicScript ? fontFamilies.latin : fontFamilies.arabic;

  // Web gets a stack so mixed-script text (an Arabic street name in English) uses the matching face.
  const fontFamily = (weight: FontWeight): string =>
    Platform.OS === 'web' ? `${primary[weight]}, ${secondary[weight]}, ${WEB_FALLBACK_FONTS}` : primary[weight];

  const textStyles = new Map<string, TextStyle>();
  const textStyle = (variant: TypeVariant, weight?: FontWeight): TextStyle => {
    const key = `${variant}:${weight ?? ''}`;
    let style = textStyles.get(key);
    if (!style) {
      const t = typeScale[variant];
      style = {
        fontFamily: fontFamily(weight ?? t.weight),
        fontSize: t.size,
        lineHeight: arabicScript ? Math.round(t.lineHeight * ARABIC_LINE_HEIGHT_FACTOR) : t.lineHeight,
      };
      textStyles.set(key, style);
    }
    return style;
  };

  return {
    scheme,
    colors: palette[scheme],
    spacing,
    radius,
    layout,
    typeScale,
    motion,
    shadows,
    isRTL,
    language,
    fontFamily,
    textStyle,
  };
}

const themes = new Map<string, Theme>();

/** One shared theme object per scheme × language × direction, so identity only changes when they do. */
export function getTheme(scheme: ColorScheme, language: LanguageCode, isRTL: boolean): Theme {
  const key = `${scheme}:${language}:${isRTL ? 'rtl' : 'ltr'}`;
  let theme = themes.get(key);
  if (!theme) {
    theme = buildTheme(scheme, language, isRTL);
    themes.set(key, theme);
  }
  return theme;
}

const ThemeContext = createContext<Theme>(getTheme('light', 'en', false));

export function useTheme(): Theme {
  return use(ThemeContext);
}

/** Layout direction for a language on this platform (see the file comment). */
function layoutIsRTL(language: LanguageCode): boolean {
  return Platform.OS === 'web' ? isRTLLanguage(language) : I18nManager.isRTL;
}

/** Web: the attributes that make react-native-web resolve start/end and text direction for a subtree. */
function webDirectionProps(theme: Theme): object {
  return Platform.OS === 'web' ? { dir: theme.isRTL ? 'rtl' : 'ltr', lang: theme.language } : {};
}

/**
 * Forces a subtree to lay out left-to-right (phone numbers, codes, plates inside right-to-left
 * screens). Spread the props on the View and add the style.
 */
export const forceLTR: { props: object; style: ViewStyle } = {
  props: Platform.OS === 'web' ? { dir: 'ltr' } : {},
  style: Platform.OS === 'web' ? {} : { direction: 'ltr' },
};

export interface ThemeProviderProps {
  children: ReactNode;
  /** Forces a scheme for this subtree (e.g. a dark navigation screen); defaults to the setting. */
  scheme?: ColorScheme;
}

export function ThemeProvider({ children, scheme }: ThemeProviderProps) {
  const preference = useSettingsStore((s) => s.theme);
  const language = useSettingsStore((s) => s.language) ?? 'en';
  const system = useColorScheme();
  useLanguageSync();

  const resolved: ColorScheme = scheme ?? (preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference);
  const theme = getTheme(resolved, language, layoutIsRTL(language));

  return (
    <ThemeContext value={theme}>
      {Platform.OS === 'web' ? (
        <View {...webDirectionProps(theme)} style={styles.fill}>
          {children}
        </View>
      ) : (
        children
      )}
    </ThemeContext>
  );
}

/**
 * Re-applies the text direction inside portals (modals render outside the provider's DOM subtree on
 * web). A plain View on native.
 */
export function DirectionBoundary({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return (
    <View {...webDirectionProps(theme)} style={style}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
