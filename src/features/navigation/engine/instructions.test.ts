import type { RouteStep } from '@/services/types';

import { instructionFor } from './instructions';

const step = (type: RouteStep['maneuver']['type'], modifier: RouteStep['maneuver']['modifier'], name: string, exit?: number): RouteStep => ({
  id: 's',
  maneuver: { type, modifier, location: { latitude: 0, longitude: 0 }, bearingBefore: 0, bearingAfter: 0, ...(exit ? { exit } : {}) },
  name,
  distanceM: 100,
  durationS: 10,
  geometry: [],
});

describe('instructionFor', () => {
  it('turn left onto a named road', () => {
    expect(instructionFor(step('turn', 'left', 'Palestine St'))).toEqual({ key: 'drive:maneuver.turnLeft', params: { road: 'Palestine St' } });
  });
  it('an empty road name uses the NoRoad key', () => {
    expect(instructionFor(step('turn', 'left', ''))).toEqual({ key: 'drive:maneuver.turnLeftNoRoad', params: {} });
  });
  it('roundabout with an exit', () => {
    expect(instructionFor(step('roundabout', undefined, 'Ring Rd', 3))).toEqual({
      key: 'drive:maneuver.roundabout',
      params: { exit: 3, road: 'Ring Rd' },
    });
  });
  it('arrive has no parameters', () => {
    expect(instructionFor(step('arrive', undefined, 'X'))).toEqual({ key: 'drive:maneuver.arrive', params: {} });
  });
});
