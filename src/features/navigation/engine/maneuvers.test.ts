import type { Maneuver } from '@/services/types';

import { maneuverIcon } from './maneuvers';

const m = (type: Maneuver['type'], modifier?: Maneuver['modifier'], exit?: number): Pick<Maneuver, 'type' | 'modifier' | 'exit'> => ({
  type,
  ...(modifier ? { modifier } : {}),
  ...(exit !== undefined ? { exit } : {}),
});

describe('maneuverIcon', () => {
  it.each([
    [m('turn', 'left'), { icon: 'turn-left' }],
    [m('turn', 'slight right'), { icon: 'turn-slight-right' }],
    [m('turn', 'sharp left'), { icon: 'turn-sharp-left' }],
    [m('continue', 'uturn'), { icon: 'uturn' }],
    [m('new name'), { icon: 'straight' }],
    [m('roundabout', undefined, 2), { icon: 'roundabout', exit: 2 }],
    [m('fork', 'slight left'), { icon: 'fork-left' }],
    [m('off ramp', 'right'), { icon: 'ramp-right' }],
    [m('merge', 'left'), { icon: 'merge-left' }],
    [m('end of road', 'right'), { icon: 'turn-right' }],
    [m('depart'), { icon: 'depart' }],
    [m('arrive'), { icon: 'arrive' }],
  ])('%j', (input, expected) => {
    expect(maneuverIcon(input)).toEqual(expected);
  });
});
