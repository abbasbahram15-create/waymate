/**
 * Emergency numbers for the Safety centre's SOS card (Task P renders them; tapping calls `tel:<dial>`).
 *
 * Checked 2026-12-05 by the cost/legal research (docs/COSTS.md, research notes in docs/DECISIONS.md):
 * - Federal Iraq: 911 is the Interior Ministry's free unified number (police, ambulance, fire, traffic accidents);
 *   its central Baghdad centre has run since July 2025 and merged 26 hotlines. Ambulance 122 and Civil Defence 115
 *   still work. 104 is the older police short code, still widely known, so it is listed last.
 *   Sources: shafaq.com "Iraq inaugurates first centralized 911 center" (2025-07-27); GOV.UK Iraq travel advice.
 * - Kurdistan Region: Police 104, Ambulance 122, Civil Defence 115 (asks to be called first for any incident),
 *   family-protection hotline 119 (free, 24/7). No source confirms that 911 works there, so it is not listed.
 *   Sources: kurdistan24.net (2025-03-29, 2024-11-26); Swedish embassy travel page (2026-12-02).
 * 112 is not reliable in Iraq and is deliberately left out. Re-check these numbers every quarter.
 *
 * Labels are translated by Task P in the `safety` namespace (suggested keys: `sos.service.<service>`), and the
 * screen shows a short "numbers can differ by province — confirm locally" note with EMERGENCY_NUMBERS_CHECKED_ON.
 */
import type { LanguageCode, LatLng } from '@/services/types';

export type EmergencyRegion = 'federal' | 'kurdistan';

export type EmergencyService = 'unified' | 'police' | 'ambulance' | 'fire' | 'familyProtection';

export interface EmergencyNumber {
  service: EmergencyService;
  /** Digits to dial, ASCII only: `tel:${dial}`. Always render LTR (isolateLTR / useFormat().digits). */
  dial: string;
  /** The one big SOS button of the region. Exactly one per region. */
  primary: boolean;
}

export const EMERGENCY_NUMBERS: Readonly<Record<EmergencyRegion, readonly EmergencyNumber[]>> = {
  federal: [
    { service: 'unified', dial: '911', primary: true },
    { service: 'ambulance', dial: '122', primary: false },
    { service: 'fire', dial: '115', primary: false },
    { service: 'police', dial: '104', primary: false },
  ],
  kurdistan: [
    { service: 'police', dial: '104', primary: true },
    { service: 'ambulance', dial: '122', primary: false },
    { service: 'fire', dial: '115', primary: false },
    { service: 'familyProtection', dial: '119', primary: false },
  ],
};

/** ISO date the numbers were last checked (shown under the SOS card). */
export const EMERGENCY_NUMBERS_CHECKED_ON = '2026-12-05';

/**
 * Rough outline of the Kurdistan Region (Duhok, Erbil, Sulaymaniyah and Halabja governorates, as administered
 * since 2017), [latitude, longitude] clockwise from the Iraq–Syria–Turkey tripoint. Deliberately coarse: it only
 * picks which set of numbers is shown first, and the screen always lets the user switch region.
 * Kirkuk, Mosul, Makhmur and Khanaqin fall outside.
 */
const KURDISTAN_OUTLINE: readonly (readonly [number, number])[] = [
  [37.1, 42.35],
  [37.33, 42.8],
  [37.33, 43.5],
  [37.25, 44.0],
  [37.38, 44.6],
  [37.1, 44.85],
  [36.7, 45.1],
  [36.3, 45.35],
  [35.85, 45.7],
  [35.6, 46.1],
  [35.1, 46.15],
  [34.75, 45.8],
  [34.5, 45.45],
  [34.7, 45.05],
  [35.3, 44.75],
  [35.85, 44.2],
  [35.8, 43.7],
  [36.05, 43.4],
  [36.35, 43.45],
  [36.62, 43.15],
  [36.75, 42.75],
  [36.9, 42.45],
];

/** Ray casting point-in-polygon on the outline above (planar is fine at this scale). */
export function isInKurdistanRegion(coords: LatLng): boolean {
  const { latitude: y, longitude: x } = coords;
  let inside = false;
  for (let i = 0, j = KURDISTAN_OUTLINE.length - 1; i < KURDISTAN_OUTLINE.length; j = i++) {
    const [yi, xi] = KURDISTAN_OUTLINE[i];
    const [yj, xj] = KURDISTAN_OUTLINE[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Which set of numbers to show first.
 * Pass `coords` only for a real fix (gps / simulated / last-known) — never DEFAULT_FIX, which is Baghdad.
 * Without a fix, Kurdish (Sorani) speakers get the Kurdistan Region set, everyone else the federal set.
 */
export function defaultEmergencyRegion(coords: LatLng | null, language: LanguageCode | null): EmergencyRegion {
  if (coords) return isInKurdistanRegion(coords) ? 'kurdistan' : 'federal';
  return language === 'ckb' ? 'kurdistan' : 'federal';
}

/** The big SOS number for a region. */
export function primaryEmergencyNumber(region: EmergencyRegion): EmergencyNumber {
  const found = EMERGENCY_NUMBERS[region].find((n) => n.primary);
  if (!found) throw new Error(`No primary emergency number for ${region}`);
  return found;
}
