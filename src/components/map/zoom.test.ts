import { haversineM } from './geometry';
import {
  altitudeForZoom,
  centerForBounds,
  fromMapLibreZoom,
  metersPerPoint,
  toMapLibreZoom,
  zoomForAltitude,
  zoomForBounds,
  zoomForRadius,
} from './zoom';

describe('zoomForRadius', () => {
  it('shows a 1 km radius at a city zoom (plan value: 13..14.5)', () => {
    const zoom = zoomForRadius(1000, 33.3, 800);
    expect(zoom).toBeGreaterThanOrEqual(13);
    expect(zoom).toBeLessThanOrEqual(14.5);
  });

  it('zooms out exactly one level when the radius doubles', () => {
    expect(zoomForRadius(1000, 33.3, 800) - zoomForRadius(2000, 33.3, 800)).toBeCloseTo(1, 6);
  });

  it('zooms in when the viewport is taller', () => {
    expect(zoomForRadius(1000, 33.3, 1600)).toBeGreaterThan(zoomForRadius(1000, 33.3, 800));
  });

  it('uses the narrower side when a width is given', () => {
    // A landscape viewport is limited by its height, a portrait one by its width.
    expect(zoomForRadius(1000, 33.3, 400, 800)).toBeCloseTo(zoomForRadius(1000, 33.3, 800, 400), 6);
  });

  it('never returns NaN or Infinity for degenerate input', () => {
    for (const z of [zoomForRadius(0, 33.3, 800), zoomForRadius(1000, 90, 800), zoomForRadius(1000, 33.3, 0)]) {
      expect(Number.isFinite(z)).toBe(true);
    }
  });
});

describe('altitude <-> zoom (Apple Maps camera)', () => {
  it('round-trips (plan value: 15 ± 0.01)', () => {
    expect(Math.abs(zoomForAltitude(altitudeForZoom(15, 33.3, 800), 33.3, 800) - 15)).toBeLessThan(0.01);
  });

  it('halves the altitude for every zoom level', () => {
    expect(altitudeForZoom(16, 33.3, 800) / altitudeForZoom(15, 33.3, 800)).toBeCloseTo(0.5, 6);
  });

  it('gives a plausible street-level altitude', () => {
    // Zoom 15 on an 800 pt tall view covers ~3.3 km of ground: the camera is a few km up.
    const altitude = altitudeForZoom(15, 33.3, 800);
    expect(altitude).toBeGreaterThan(3000);
    expect(altitude).toBeLessThan(10000);
  });
});

describe('metersPerPoint', () => {
  it('matches the Google Maps scale at the equator (zoom 0: 156 km per point)', () => {
    expect(metersPerPoint(0, 0)).toBeCloseTo(156543.03, 1);
  });

  it('shrinks with the cosine of the latitude', () => {
    expect(metersPerPoint(10, 60) / metersPerPoint(10, 0)).toBeCloseTo(0.5, 6);
  });
});

describe('zoomForBounds', () => {
  const baghdad = { north: 33.35, south: 33.3, east: 44.45, west: 44.38 };

  it('fits the bounds inside the viewport', () => {
    const zoom = zoomForBounds(baghdad, { width: 390, height: 844 });
    const widthM = 6_500; // ~0.07° of longitude at 33.3° N
    expect(metersPerPoint(zoom, 33.325) * 390).toBeGreaterThanOrEqual(widthM * 0.95);
    expect(zoom).toBeGreaterThan(12);
    expect(zoom).toBeLessThan(14);
  });

  it('zooms out when padding takes space', () => {
    const plain = zoomForBounds(baghdad, { width: 390, height: 844 });
    const padded = zoomForBounds(baghdad, { width: 390, height: 844 }, { left: 60, right: 60, top: 0, bottom: 0 });
    expect(padded).toBeLessThan(plain);
  });

  it('returns the maximum zoom for a single point', () => {
    const point = { north: 33.3, south: 33.3, east: 44.4, west: 44.4 };
    expect(zoomForBounds(point, { width: 390, height: 844 })).toBe(22);
  });
});

describe('centerForBounds', () => {
  const iraq = { north: 37.4, south: 29.1, east: 48.6, west: 38.8 };

  it('is the middle of the bounds on the Mercator map', () => {
    const center = centerForBounds(iraq, 6);
    expect(center.longitude).toBeCloseTo(43.7, 9);
    // North of the plain average of the latitudes: Mercator stretches the north more.
    expect(center.latitude).toBeGreaterThan((iraq.north + iraq.south) / 2);
    expect(center.latitude).toBeLessThan((iraq.north + iraq.south) / 2 + 0.2);
  });

  it('returns a single point unchanged', () => {
    const point = { latitude: 36.19, longitude: 44.01 };
    expect(centerForBounds({ north: point.latitude, south: point.latitude, east: point.longitude, west: point.longitude }, 16)).toEqual(point);
  });

  it('moves the camera away from the bounds by the offset, in points at the zoom', () => {
    const point = { latitude: 33.3, longitude: 44.4 };
    const bounds = { north: point.latitude, south: point.latitude, east: point.longitude, west: point.longitude };
    // The point shows 100 pt below the camera centre: the camera centre is 100 pt north of it.
    const below = centerForBounds(bounds, 15, { x: 0, y: 100 });
    expect(below.latitude).toBeGreaterThan(point.latitude);
    expect(below.longitude).toBeCloseTo(point.longitude, 12);
    expect(haversineM(point, below)).toBeCloseTo(100 * metersPerPoint(15, point.latitude), 0);
    // ...and 50 pt to its right: the camera centre is 50 pt west of it.
    const right = centerForBounds(bounds, 15, { x: 50, y: 0 });
    expect(right.longitude).toBeLessThan(point.longitude);
    expect(haversineM(point, right)).toBeCloseTo(50 * metersPerPoint(15, point.latitude), 0);
  });
});

describe('MapLibre zoom scale', () => {
  it('is one level below the Google scale (512 px tiles)', () => {
    expect(toMapLibreZoom(15)).toBe(14);
    expect(fromMapLibreZoom(toMapLibreZoom(13.25))).toBe(13.25);
  });
});
