/** Haptic cues before a turn: a short tap at 300 m, a double tap at 50 m, a pulsing banner under 100 m. */
export type HapticCue = 'single' | 'double';

export const SINGLE_AT_M = 300;
export const DOUBLE_AT_M = 50;
export const PULSE_UNDER_M = 100;

/** The cue for the step from `prevDistanceM` to `distanceM`, fired when a threshold is crossed. */
export function hapticCue(prevDistanceM: number, distanceM: number): HapticCue | null {
  if (prevDistanceM > DOUBLE_AT_M && distanceM <= DOUBLE_AT_M) return 'double';
  if (prevDistanceM > SINGLE_AT_M && distanceM <= SINGLE_AT_M) return 'single';
  return null;
}

export function shouldPulse(distanceM: number): boolean {
  return distanceM < PULSE_UNDER_M;
}
