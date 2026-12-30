/**
 * The 10 font faces Axiaway uses: Plus Jakarta Sans (Latin) and Vazirmatn (Arabic script: Arabic and
 * Kurdish), weights 400–800. Imported per face so the bundle carries only these files.
 *
 *   const [loaded, error] = useFonts(FONT_ASSETS);
 */
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { Vazirmatn_400Regular } from '@expo-google-fonts/vazirmatn/400Regular';
import { Vazirmatn_500Medium } from '@expo-google-fonts/vazirmatn/500Medium';
import { Vazirmatn_600SemiBold } from '@expo-google-fonts/vazirmatn/600SemiBold';
import { Vazirmatn_700Bold } from '@expo-google-fonts/vazirmatn/700Bold';
import { Vazirmatn_800ExtraBold } from '@expo-google-fonts/vazirmatn/800ExtraBold';

import { fontFamilies } from './tokens';

/** Font family name (as in `tokens.fontFamilies`) → bundled asset. Pass to `useFonts`. */
export const FONT_ASSETS: Record<string, number> = {
  [fontFamilies.latin['400']]: PlusJakartaSans_400Regular,
  [fontFamilies.latin['500']]: PlusJakartaSans_500Medium,
  [fontFamilies.latin['600']]: PlusJakartaSans_600SemiBold,
  [fontFamilies.latin['700']]: PlusJakartaSans_700Bold,
  [fontFamilies.latin['800']]: PlusJakartaSans_800ExtraBold,
  [fontFamilies.arabic['400']]: Vazirmatn_400Regular,
  [fontFamilies.arabic['500']]: Vazirmatn_500Medium,
  [fontFamilies.arabic['600']]: Vazirmatn_600SemiBold,
  [fontFamilies.arabic['700']]: Vazirmatn_700Bold,
  [fontFamilies.arabic['800']]: Vazirmatn_800ExtraBold,
};
