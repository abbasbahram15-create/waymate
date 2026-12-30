/**
 * Semantic tones shared by chips, badges, banners, toasts and progress bars. Each tone gives a solid
 * and a soft background with a text colour that keeps WCAG AA contrast in both schemes.
 */
import type { Theme } from '@/theme';
import { mix } from '@/theme/color';

export type Tone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger';

export interface ToneColors {
  /** Strong fill (badges, primary-like buttons). */
  solid: string;
  /** Text and icons on `solid`. */
  onSolid: string;
  /** Quiet fill (chips, banners). */
  soft: string;
  /** Text and icons on `soft`. */
  onSoft: string;
}

export function toneColors(theme: Theme, tone: Tone): ToneColors {
  const c = theme.colors;
  const light = theme.scheme === 'light';
  switch (tone) {
    case 'neutral':
      return { solid: c.text, onSolid: c.bg, soft: c.surfaceAlt, onSoft: c.textSecondary };
    case 'primary':
      return { solid: c.primary, onSolid: c.onPrimary, soft: c.primarySoft, onSoft: light ? c.primary : mix(c.primary, c.text, 0.4) };
    case 'accent':
      return { solid: c.accent, onSolid: c.onAccent, soft: c.accentSoft, onSoft: light ? mix(c.accent, c.text, 0.45) : c.accent };
    case 'success':
      return {
        solid: light ? mix(c.success, c.text, 0.2) : mix(c.success, c.bg, 0.4),
        onSolid: c.onPrimary,
        soft: c.successSoft,
        onSoft: light ? mix(c.success, c.text, 0.4) : c.success,
      };
    case 'warning':
      return { solid: c.warning, onSolid: c.onAccent, soft: c.warningSoft, onSoft: light ? mix(c.warning, c.text, 0.45) : c.warning };
    case 'danger':
      return {
        solid: light ? c.danger : mix(c.danger, c.bg, 0.25),
        onSolid: c.onPrimary,
        soft: c.dangerSoft,
        onSoft: light ? mix(c.danger, c.text, 0.25) : c.danger,
      };
  }
}
