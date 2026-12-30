/** Maps an OSRM maneuver to one of the drawn arrow icons. */
import type { Maneuver, ManeuverModifier } from '@/services/types';

export type ManeuverIconName =
  | 'depart'
  | 'straight'
  | 'turn-slight-left'
  | 'turn-left'
  | 'turn-sharp-left'
  | 'turn-slight-right'
  | 'turn-right'
  | 'turn-sharp-right'
  | 'uturn'
  | 'roundabout'
  | 'merge-left'
  | 'merge-right'
  | 'fork-left'
  | 'fork-right'
  | 'ramp-left'
  | 'ramp-right'
  | 'arrive';

export interface ManeuverIconSpec {
  icon: ManeuverIconName;
  /** Roundabout exit number. */
  exit?: number;
}

type Side = 'left' | 'right' | 'straight';

function sideOf(modifier: ManeuverModifier | undefined): Side {
  if (!modifier || modifier === 'straight' || modifier === 'uturn') return 'straight';
  return modifier.endsWith('left') ? 'left' : 'right';
}

function turnIcon(modifier: ManeuverModifier | undefined): ManeuverIconName {
  switch (modifier) {
    case 'left':
      return 'turn-left';
    case 'slight left':
      return 'turn-slight-left';
    case 'sharp left':
      return 'turn-sharp-left';
    case 'right':
      return 'turn-right';
    case 'slight right':
      return 'turn-slight-right';
    case 'sharp right':
      return 'turn-sharp-right';
    case 'uturn':
      return 'uturn';
    default:
      return 'straight';
  }
}

export function maneuverIcon(m: Pick<Maneuver, 'type' | 'modifier' | 'exit'>): ManeuverIconSpec {
  const side = sideOf(m.modifier);
  switch (m.type) {
    case 'depart':
      return { icon: 'depart' };
    case 'arrive':
      return { icon: 'arrive' };
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn':
    case 'exit roundabout':
    case 'exit rotary':
      return m.exit !== undefined ? { icon: 'roundabout', exit: m.exit } : { icon: 'roundabout' };
    case 'fork':
      return { icon: side === 'left' ? 'fork-left' : side === 'right' ? 'fork-right' : 'straight' };
    case 'on ramp':
    case 'off ramp':
      return { icon: side === 'left' ? 'ramp-left' : side === 'right' ? 'ramp-right' : 'straight' };
    case 'merge':
      return { icon: side === 'left' ? 'merge-left' : side === 'right' ? 'merge-right' : 'straight' };
    case 'turn':
    case 'end of road':
    case 'continue':
      return { icon: turnIcon(m.modifier) };
    default:
      // new name, use lane, notification: keep going.
      return { icon: 'straight' };
  }
}
