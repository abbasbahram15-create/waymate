/**
 * Design tokens (docs/SPEC.md §6). CONTRACT FILE: shared by the UI kit, map, illustrations and every screen.
 * Hex colours live here (and in map styles / illustrations) only. Additive changes only.
 */
import type { ReportType, TrafficSeverity } from '@/services/types';

export type ColorScheme = 'light' | 'dark';

export interface ColorTokens {
  /** Screen background. */
  bg: string;
  /** Cards, sheets, bars. */
  surface: string;
  /** Inputs, chips, grouped rows. */
  surfaceAlt: string;
  /** Hairlines and outlines. */
  border: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  /** Lapis: primary buttons, the route, links. */
  primary: string;
  primarySoft: string;
  onPrimary: string;
  /** Saffron: Report button, highlights, reputation. */
  accent: string;
  accentSoft: string;
  onAccent: string;
  /** Palm green: confirmed, verified. */
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  /** Scrim behind modal sheets and dialogs. */
  overlay: string;
  /** Background of round floating map controls. */
  mapControl: string;
  routeCasing: string;
  routeAlternative: string;
}

export const palette: Record<ColorScheme, ColorTokens> = {
  light: {
    bg: '#F6F4EF',
    surface: '#FFFFFF',
    surfaceAlt: '#EFECE4',
    border: '#E3DED3',
    text: '#11151F',
    textSecondary: '#5B6170',
    textTertiary: '#8A8F9C',
    primary: '#1F4FD8',
    primarySoft: '#E6ECFD',
    onPrimary: '#FFFFFF',
    accent: '#F2A71B',
    accentSoft: '#FDF3DD',
    onAccent: '#2A1E00',
    success: '#12945A',
    successSoft: '#E3F5EC',
    warning: '#E58A00',
    warningSoft: '#FDF1DC',
    danger: '#D92D3A',
    dangerSoft: '#FCE7E9',
    overlay: 'rgba(17, 21, 31, 0.45)',
    mapControl: '#FFFFFF',
    routeCasing: '#FFFFFF',
    routeAlternative: '#9AA3B5',
  },
  dark: {
    bg: '#0A0E1A',
    surface: '#121829',
    surfaceAlt: '#19213A',
    border: '#252E4A',
    text: '#EEF1F8',
    textSecondary: '#A6AEC4',
    textTertiary: '#737C96',
    primary: '#3563F0',
    primarySoft: '#1A2550',
    onPrimary: '#FFFFFF',
    accent: '#F5B53F',
    accentSoft: '#33280F',
    onAccent: '#2A1E00',
    success: '#2BC27E',
    successSoft: '#10301F',
    warning: '#F2A33A',
    warningSoft: '#33260F',
    danger: '#FF5A64',
    dangerSoft: '#3A1418',
    overlay: 'rgba(0, 0, 0, 0.6)',
    mapControl: '#121829',
    routeCasing: '#0A0E1A',
    routeAlternative: '#9AA3B5',
  },
};

/** Road report type colours (same in light and dark). */
export const reportColors: Record<ReportType, string> = {
  traffic: '#E8590C',
  police: '#1F4FD8',
  accident: '#D92D3A',
  hazard: '#F2A71B',
  checkpoint: '#0F9D8F',
  closure: '#7A1630',
};

/** Text/icon colour on top of a report colour. */
export const onReportColors: Record<ReportType, string> = {
  traffic: '#FFFFFF',
  police: '#FFFFFF',
  accident: '#FFFFFF',
  hazard: '#2A1E00',
  checkpoint: '#FFFFFF',
  closure: '#FFFFFF',
};

export const trafficColors: Record<TrafficSeverity, string> = {
  moderate: '#F2A33A',
  heavy: '#E8590C',
  standstill: '#A61E2A',
};

/** Initials-avatar backgrounds (white initials on top). `PublicProfile.avatarColor` is one of these. */
export const avatarColors = ['#1F4FD8', '#0F9D8F', '#E8590C', '#7A1630', '#12945A', '#B7791F', '#8E5B3A', '#2F6F8F'] as const;

/** Common car colours for the driver setup swatches (name keys are translated in `rides:colors.*`). */
export const carColors = {
  white: '#F4F4F2',
  silver: '#C0C4CB',
  grey: '#7D838C',
  black: '#1B1D22',
  yellow: '#F2C230',
  orange: '#E8762C',
  red: '#C8323C',
  blue: '#2A5BB8',
  green: '#2E7D4F',
  beige: '#D8C7A3',
  brown: '#6E4B33',
} as const;
export type CarColorName = keyof typeof carColors;

/** 4-pt grid. */
export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
  huge: 48,
} as const;
export type SpacingKey = keyof typeof spacing;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;
export type RadiusKey = keyof typeof radius;

export const layout = {
  /** Horizontal screen padding. */
  screenPadding: 20,
  /** Minimum touch target (pt). */
  minTouch: 48,
  /** Minimum touch target while navigating (pt). */
  navTouch: 56,
  /** Max content width on tablets / web. */
  maxContentWidth: 560,
} as const;

export type FontWeight = '400' | '500' | '600' | '700' | '800';

export type TypeVariant =
  | 'display'
  | 'title'
  | 'headline'
  | 'body'
  | 'bodyStrong'
  | 'callout'
  | 'caption'
  | 'micro'
  | 'navNumber';

export interface TypeStyle {
  size: number;
  lineHeight: number;
  weight: FontWeight;
}

/** Type scale (pt). Arabic-script line heights are multiplied by ARABIC_LINE_HEIGHT_FACTOR. */
export const typeScale: Record<TypeVariant, TypeStyle> = {
  display: { size: 34, lineHeight: 40, weight: '800' },
  title: { size: 26, lineHeight: 32, weight: '700' },
  headline: { size: 20, lineHeight: 26, weight: '700' },
  body: { size: 16, lineHeight: 24, weight: '400' },
  bodyStrong: { size: 16, lineHeight: 24, weight: '600' },
  callout: { size: 15, lineHeight: 21, weight: '500' },
  caption: { size: 13, lineHeight: 18, weight: '500' },
  micro: { size: 12, lineHeight: 16, weight: '600' },
  /** Navigation distance / ETA numerals (use tabular figures). */
  navNumber: { size: 44, lineHeight: 48, weight: '800' },
};

export const ARABIC_LINE_HEIGHT_FACTOR = 1.15;

/** Font family names as registered by @expo-google-fonts (load them all in the root layout). */
export const fontFamilies: Record<'latin' | 'arabic', Record<FontWeight, string>> = {
  latin: {
    '400': 'PlusJakartaSans_400Regular',
    '500': 'PlusJakartaSans_500Medium',
    '600': 'PlusJakartaSans_600SemiBold',
    '700': 'PlusJakartaSans_700Bold',
    '800': 'PlusJakartaSans_800ExtraBold',
  },
  arabic: {
    '400': 'Vazirmatn_400Regular',
    '500': 'Vazirmatn_500Medium',
    '600': 'Vazirmatn_600SemiBold',
    '700': 'Vazirmatn_700Bold',
    '800': 'Vazirmatn_800ExtraBold',
  },
};

export const motion = {
  /** Sheets, cards, panels. */
  spring: { damping: 18, stiffness: 220, mass: 1 },
  fadeMs: 180,
  pressScale: 0.97,
} as const;

/** Floating map controls in light mode (dark mode uses a 1 px `border` instead). */
export const shadows = {
  floating: '0px 4px 16px rgba(0, 0, 0, 0.08)',
  raised: '0px 8px 24px rgba(0, 0, 0, 0.12)',
} as const;
