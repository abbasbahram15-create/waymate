import type { LatLng } from '@/services/types';

import { boundsCenter, boundsOf, circlePolygon, destinationPoint, haversineM } from './geometry';

/** Independent haversine (mean Earth radius) so the test does not trust the module it checks. */
function haversine(a: LatLng, b: LatLng): number {
  const R = 6_371_008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const tahrir: LatLng = { latitude: 33.3287, longitude: 44.4209 };

describe('circlePolygon', () => {
  it('has steps + 1 points, closed, all on the radius (plan: 65 points, 500 m ± 1%)', () => {
    const ring = circlePolygon(tahrir, 500, 64);
    expect(ring).toHaveLength(65);
    expect(ring[0]).toEqual(ring[64]);
    for (const p of ring) {
      const d = haversine(tahrir, p);
      expect(d).toBeGreaterThan(495);
      expect(d).toBeLessThan(505);
    }
  });

  it('defaults to 64 steps', () => {
    expect(circlePolygon(tahrir, 300)).toHaveLength(65);
  });

  it('starts due north and goes clockwise', () => {
    const ring = circlePolygon(tahrir, 1000, 4);
    expect(ring[0].latitude).toBeGreaterThan(tahrir.latitude);
    expect(ring[0].longitude).toBeCloseTo(tahrir.longitude, 9);
    expect(ring[1].longitude).toBeGreaterThan(tahrir.longitude); // east
    expect(ring[2].latitude).toBeLessThan(tahrir.latitude); // south
    expect(ring[3].longitude).toBeLessThan(tahrir.longitude); // west
  });

  it('keeps at least a triangle for silly step counts', () => {
    expect(circlePolygon(tahrir, 100, 1).length).toBeGreaterThanOrEqual(4);
  });
});

describe('boundsOf', () => {
  it('returns the box around 3 points', () => {
    const b = boundsOf([
      { latitude: 33.31, longitude: 44.36 },
      { latitude: 36.19, longitude: 44.01 },
      { latitude: 30.5, longitude: 47.78 },
    ]);
    expect(b).toEqual({ north: 36.19, south: 30.5, east: 47.78, west: 44.01 });
  });

  it('is a zero-size box for one point', () => {
    expect(boundsOf([tahrir])).toEqual({ north: 33.3287, south: 33.3287, east: 44.4209, west: 44.4209 });
  });

  it('rejects an empty list', () => {
    expect(() => boundsOf([])).toThrow(RangeError);
  });

  it('has a centre in the middle', () => {
    expect(boundsCenter({ north: 34, south: 32, east: 45, west: 43 })).toEqual({ latitude: 33, longitude: 44 });
  });
});

describe('spherical helpers', () => {
  it('destinationPoint and haversineM agree', () => {
    const p = destinationPoint(tahrir, 1234, 77);
    expect(haversineM(tahrir, p)).toBeCloseTo(1234, 3);
    expect(haversine(tahrir, p)).toBeCloseTo(1234, 3);
  });
});
