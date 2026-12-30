/**
 * Community reputation rules (ARCHITECTURE §10.3), shared by the backend and the UI.
 * Points: +5 per report, +1 per "still there" a report receives, +1 per thanks.
 */

export const REPUTATION_POINTS = { report: 5, stillThere: 1, thanks: 1 } as const;

export type ReputationLevel = 'newcomer' | 'scout' | 'guide' | 'navigator' | 'legend';

export const LEVELS: readonly { level: ReputationLevel; min: number }[] = [
  { level: 'newcomer', min: 0 },
  { level: 'scout', min: 50 },
  { level: 'guide', min: 200 },
  { level: 'navigator', min: 600 },
  { level: 'legend', min: 1500 },
];

export interface LevelInfo {
  level: ReputationLevel;
  /** Points where this level starts. */
  min: number;
  /** Points where the next level starts, or null at the top level. */
  nextMin: number | null;
  /** 0..1 progress from `min` to `nextMin` (1 at the top level). */
  progress: number;
}

export function levelForPoints(points: number): LevelInfo {
  const p = Number.isFinite(points) ? Math.max(0, points) : 0;
  let index = 0;
  for (let i = 0; i < LEVELS.length; i++) if (p >= LEVELS[i].min) index = i;
  const { level, min } = LEVELS[index];
  const next = LEVELS[index + 1];
  if (!next) return { level, min, nextMin: null, progress: 1 };
  return { level, min, nextMin: next.min, progress: Math.min(1, (p - min) / (next.min - min)) };
}
