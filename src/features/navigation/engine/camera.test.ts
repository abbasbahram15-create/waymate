import { navigationPadding, zoomForSpeed } from './camera';

describe('camera', () => {
  it('zooms in when standing and out when fast', () => {
    expect(zoomForSpeed(0)).toBe(17.5);
    expect(zoomForSpeed(130)).toBe(15);
    expect(zoomForSpeed(300)).toBe(15);
  });
  it('never zooms in as speed rises', () => {
    let prev = zoomForSpeed(0);
    for (let kmh = 1; kmh <= 160; kmh++) {
      const z = zoomForSpeed(kmh);
      expect(z).toBeLessThanOrEqual(prev);
      prev = z;
    }
  });
  it('puts the centre of the free area at about two thirds of the screen', () => {
    const { top = 0, bottom = 0 } = navigationPadding(900);
    expect((top + 900 - bottom) / 2 / 900).toBeCloseTo(0.665, 2);
  });
});
