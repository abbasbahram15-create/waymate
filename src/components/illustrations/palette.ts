/**
 * Illustration colours: lapis, saffron and sand, tuned for the light and dark schemes.
 * Hex values are allowed here (CLAUDE.md: theme, map styles and illustrations).
 */
import type { ColorScheme } from '@/theme/tokens';

export interface IllustrationPalette {
  /** The round sand (or night-lapis) disc behind every illustration. */
  backdrop: string;
  backdropDeep: string;
  lapis: string;
  lapisDeep: string;
  lapisSoft: string;
  saffron: string;
  saffronDeep: string;
  saffronSoft: string;
  /** Ink on saffron (matches the theme's onAccent). */
  onSaffron: string;
  palm: string;
  /** Paper-like surfaces (cards, bubbles, screens). */
  card: string;
  cardLine: string;
  road: string;
  /** Strong line that reads against the backdrop (poles, outlines). */
  line: string;
  ink: string;
  inkSoft: string;
  white: string;
  shadow: string;
}

const LIGHT: IllustrationPalette = {
  backdrop: '#EFE7D6',
  backdropDeep: '#E5DAC3',
  lapis: '#1F4FD8',
  lapisDeep: '#173CA8',
  lapisSoft: '#C8D5FA',
  saffron: '#F2A71B',
  saffronDeep: '#D98B0C',
  saffronSoft: '#FBE4B4',
  onSaffron: '#2A1E00',
  palm: '#12945A',
  card: '#FFFFFF',
  cardLine: '#E7E1D5',
  road: '#3A4257',
  line: '#1B2233',
  ink: '#1B2233',
  inkSoft: '#8A8F9C',
  white: '#FFFFFF',
  shadow: 'rgba(17, 21, 31, 0.10)',
};

const DARK: IllustrationPalette = {
  backdrop: '#151D35',
  backdropDeep: '#1C2645',
  lapis: '#3563F0',
  lapisDeep: '#2448C2',
  lapisSoft: '#2B3B78',
  saffron: '#F5B53F',
  saffronDeep: '#D7962B',
  saffronSoft: '#4A3B19',
  onSaffron: '#2A1E00',
  palm: '#2BC27E',
  card: '#222C4D',
  cardLine: '#34416D',
  road: '#2A3456',
  line: '#B7C0D8',
  ink: '#0B1020',
  inkSoft: '#7D86A3',
  white: '#FFFFFF',
  shadow: 'rgba(0, 0, 0, 0.35)',
};

export function illustrationPalette(scheme: ColorScheme): IllustrationPalette {
  return scheme === 'dark' ? DARK : LIGHT;
}
