import { centerShowingAt, coordinateAtOffset, groundOffset, paddedCenterOffset } from './camera-offset';
import { haversineM } from './geometry';
import { MAPKIT_FIELD_OF_VIEW_DEG, altitudeForZoom, metersPerPoint } from './zoom';

const BAGHDAD = { latitude: 33.3152, longitude: 44.4209 };
const HEIGHT = 800;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

describe('paddedCenterOffset', () => {
  it('is the middle of the area inside the padding, from the view centre', () => {
    expect(paddedCenterOffset({ top: 100, right: 0, bottom: 300, left: 20 })).toEqual({ x: 10, y: -100 });
    expect(paddedCenterOffset({ top: 40, right: 16, bottom: 40, left: 16 })).toEqual({ x: 0, y: 0 });
  });
});

describe('groundOffset', () => {
  it('is metersPerPoint for each point on a flat map', () => {
    const perPoint = metersPerPoint(16, BAGHDAD.latitude);
    const ground = groundOffset({ x: 30, y: 100 }, { zoom: 16 }, BAGHDAD.latitude, HEIGHT);
    // Below the centre is behind it.
    expect(ground.forwardM).toBeCloseTo(-100 * perPoint, 9);
    expect(ground.rightM).toBeCloseTo(30 * perPoint, 9);
  });

  it('follows the tilted camera: farther ground above the centre, nearer below', () => {
    const zoom = 16.5;
    const pitch = toRadians(50);
    const cameraHeight = altitudeForZoom(zoom, BAGHDAD.latitude, HEIGHT) * Math.cos(pitch);
    const tanPerPoint = Math.tan(toRadians(MAPKIT_FIELD_OF_VIEW_DEG / 2)) / (HEIGHT / 2);
    for (const y of [-150, -40, 60, 200]) {
      // The ray through the point leans `atan(-y · tanPerPoint)` further from the vertical than the centre ray.
      const lean = Math.atan(-y * tanPerPoint);
      const expected = cameraHeight * (Math.tan(pitch + lean) - Math.tan(pitch));
      expect(groundOffset({ x: 0, y }, { zoom, pitch: 50 }, BAGHDAD.latitude, HEIGHT).forwardM).toBeCloseTo(expected, 6);
    }
    // On the centre row, sideways distances keep the scale of the camera centre.
    expect(groundOffset({ x: 80, y: 0 }, { zoom, pitch: 50 }, BAGHDAD.latitude, HEIGHT).rightM).toBeCloseTo(
      80 * metersPerPoint(zoom, BAGHDAD.latitude),
      9,
    );
  });

  it('stays finite near the horizon of a steep camera', () => {
    const ground = groundOffset({ x: 0, y: -400 }, { zoom: 16, pitch: 85 }, BAGHDAD.latitude, HEIGHT);
    expect(Number.isFinite(ground.forwardM)).toBe(true);
  });
});

describe('coordinateAtOffset / centerShowingAt', () => {
  it('turns with the heading: facing east, a point below the centre is west of it', () => {
    const below = coordinateAtOffset(BAGHDAD, { x: 0, y: 100 }, { zoom: 15, heading: 90 }, HEIGHT);
    expect(below.longitude).toBeLessThan(BAGHDAD.longitude);
    expect(below.latitude).toBeCloseTo(BAGHDAD.latitude, 5);
    expect(haversineM(BAGHDAD, below)).toBeCloseTo(100 * metersPerPoint(15, BAGHDAD.latitude), 1);
  });

  it('puts the camera centre south of a target that must show above it on a north-up map', () => {
    const center = centerShowingAt(BAGHDAD, { x: 0, y: -100 }, { zoom: 15 }, HEIGHT);
    expect(center.latitude).toBeLessThan(BAGHDAD.latitude);
    expect(center.longitude).toBeCloseTo(BAGHDAD.longitude, 6);
  });

  it('are inverses of each other', () => {
    const pose = { zoom: 16.5, heading: 35, pitch: 55 };
    const offset = { x: 12, y: -96 };
    const center = centerShowingAt(BAGHDAD, offset, pose, HEIGHT);
    expect(haversineM(BAGHDAD, coordinateAtOffset(center, offset, pose, HEIGHT))).toBeLessThan(0.01);
  });

  it('leave the coordinate alone for a zero offset', () => {
    expect(centerShowingAt(BAGHDAD, { x: 0, y: 0 }, { zoom: 15, heading: 20, pitch: 40 }, HEIGHT)).toEqual(BAGHDAD);
    expect(coordinateAtOffset(BAGHDAD, { x: 0, y: 0 }, { zoom: 15 }, HEIGHT)).toEqual(BAGHDAD);
  });
});
