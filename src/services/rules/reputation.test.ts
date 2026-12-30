import { LEVELS, REPUTATION_POINTS, levelForPoints } from './reputation';

describe('levelForPoints', () => {
  it('starts everyone as a newcomer', () => {
    expect(levelForPoints(0)).toEqual({ level: 'newcomer', min: 0, nextMin: 50, progress: 0 });
    expect(levelForPoints(49).level).toBe('newcomer');
    expect(levelForPoints(49).progress).toBeCloseTo(0.98, 5);
    expect(levelForPoints(-10)).toEqual({ level: 'newcomer', min: 0, nextMin: 50, progress: 0 });
  });

  it('moves up at each threshold with progress towards the next level', () => {
    expect(levelForPoints(50)).toEqual({ level: 'scout', min: 50, nextMin: 200, progress: 0 });
    expect(levelForPoints(125).progress).toBeCloseTo(0.5, 5);
    expect(levelForPoints(200).level).toBe('guide');
    expect(levelForPoints(600).level).toBe('navigator');
  });

  it('caps at legend', () => {
    expect(levelForPoints(1500)).toEqual({ level: 'legend', min: 1500, nextMin: null, progress: 1 });
    expect(levelForPoints(99_999).level).toBe('legend');
  });

  it('exposes the shared constants', () => {
    expect(REPUTATION_POINTS).toEqual({ report: 5, stillThere: 1, thanks: 1 });
    expect(LEVELS.map((l) => l.min)).toEqual([0, 50, 200, 600, 1500]);
  });
});
