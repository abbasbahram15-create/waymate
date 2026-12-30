import { getTheme } from '@/theme';
import { mix } from '@/theme/color';

import { initialsOf } from './avatar';
import { toneColors, type Tone } from './tones';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TONES: Tone[] = ['neutral', 'primary', 'accent', 'success', 'warning', 'danger'];

describe('toneColors', () => {
  for (const scheme of ['light', 'dark'] as const) {
    const theme = getTheme(scheme, 'en', false);
    for (const tone of TONES) {
      it(`keeps AA text contrast for ${tone} in ${scheme}`, () => {
        const c = toneColors(theme, tone);
        expect(contrast(c.onSoft, c.soft)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(c.onSolid, c.solid)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe('theme text colours', () => {
  it.each(['light', 'dark'] as const)('reads well on the %s background', (scheme) => {
    const { colors } = getTheme(scheme, 'en', false);
    expect(contrast(colors.text, colors.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.textSecondary, colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.textSecondary, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.onPrimary, colors.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the Arabic-script face and taller lines for Arabic and Kurdish', () => {
    const en = getTheme('light', 'en', false).textStyle('body');
    const ar = getTheme('light', 'ar', true).textStyle('body');
    expect(ar.fontFamily).not.toBe(en.fontFamily);
    expect(ar.lineHeight).toBeGreaterThan(en.lineHeight ?? 0);
    expect(getTheme('dark', 'ckb', true).isRTL).toBe(true);
  });
});

describe('mix', () => {
  it('blends two hex colours', () => {
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#1F4FD8', '#1F4FD8', 0.3)).toBe('#1f4fd8');
  });
});

describe('initialsOf', () => {
  it('uses first and last initials for Latin names', () => {
    expect(initialsOf('Ahmed Kareem')).toBe('AK');
    expect(initialsOf('  sara  ')).toBe('S');
    expect(initialsOf('Noor Al Hashimi')).toBe('NH');
  });

  it('uses one letter for Arabic-script names', () => {
    expect(initialsOf('أحمد كريم')).toBe('أ');
    expect(initialsOf('لانا')).toBe('ل');
  });

  it('keeps the vowel of Kurdish names that start with the carrier «ئ»', () => {
    expect(initialsOf('ئارام')).toBe('ئا');
    expect(initialsOf('ئەحمەد کەریم')).toBe('ئە');
    expect(initialsOf('ئێوارە')).toBe('ئێ');
    expect(initialsOf('ئۆمێد')).toBe('ئۆ');
    expect(initialsOf('ئ')).toBe('ئ');
  });

  it('is empty for an empty name', () => {
    expect(initialsOf('   ')).toBe('');
  });
});
