/** Turns a route step into a translation key (`drive:maneuver.*`) and its parameters. */
import type { RouteStep } from '@/services/types';

import { maneuverIcon, type ManeuverIconName } from './maneuvers';

export interface Instruction {
  key: string;
  params: Record<string, string | number>;
}

const KEYS: Record<ManeuverIconName, string> = {
  depart: 'depart',
  straight: 'continue',
  'turn-slight-left': 'turnSlightLeft',
  'turn-left': 'turnLeft',
  'turn-sharp-left': 'turnSharpLeft',
  'turn-slight-right': 'turnSlightRight',
  'turn-right': 'turnRight',
  'turn-sharp-right': 'turnSharpRight',
  uturn: 'uturn',
  roundabout: 'roundabout',
  'merge-left': 'mergeLeft',
  'merge-right': 'mergeRight',
  'fork-left': 'forkLeft',
  'fork-right': 'forkRight',
  'ramp-left': 'rampLeft',
  'ramp-right': 'rampRight',
  arrive: 'arrive',
};

/** Keys that exist with and without a road name; `arrive` has one text. */
export function instructionFor(step: Pick<RouteStep, 'maneuver' | 'name' | 'ref'>): Instruction {
  const { icon, exit } = maneuverIcon(step.maneuver);
  const road = (step.name || step.ref || '').trim();
  const base = KEYS[icon];
  if (icon === 'arrive') return { key: 'drive:maneuver.arrive', params: {} };
  if (icon === 'roundabout') {
    if (exit === undefined) return { key: road ? 'drive:maneuver.roundaboutEnterRoad' : 'drive:maneuver.roundaboutEnter', params: road ? { road } : {} };
    return { key: road ? 'drive:maneuver.roundabout' : 'drive:maneuver.roundaboutNoRoad', params: road ? { exit, road } : { exit } };
  }
  return road ? { key: `drive:maneuver.${base}`, params: { road } } : { key: `drive:maneuver.${base}NoRoad`, params: {} };
}
