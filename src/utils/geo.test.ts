import {
  bearingDeg,
  boundsAround,
  cellKey,
  densifyLine,
  destinationPoint,
  distanceM,
  isInIraq,
  lineLengthM,
  nearestOnLine,
  pointAlong,
  sliceLine,
} from './geo';

const p = (latitude: number, longitude: number) => ({ latitude, longitude });

describe('distance and bearing', () => {
  it('computes haversine distances', () => {
    // One degree of latitude ≈ 111.2 km.
    expect(distanceM(p(33, 44), p(34, 44))).toBeGreaterThan(111_000);
    expect(distanceM(p(33, 44), p(34, 44))).toBeLessThan(111_400);
    // Tahrir Square → Baghdad airport ≈ 18 km.
    const d = distanceM(p(33.3287, 44.4209), p(33.2625, 44.2346));
    expect(d).toBeGreaterThan(18_000);
    expect(d).toBeLessThan(19_000);
  });

  it('computes bearings clockwise from north', () => {
    expect(bearingDeg(p(33, 44), p(34, 44))).toBeCloseTo(0, 5);
    expect(bearingDeg(p(33, 44), p(33, 45))).toBeCloseTo(89.7, 0);
    expect(bearingDeg(p(33, 44), p(32, 44))).toBeCloseTo(180, 5);
    expect(bearingDeg(p(33, 44), p(33, 43))).toBeCloseTo(270.3, 0);
  });

  it('round-trips destinationPoint', () => {
    const start = p(33.3287, 44.4209);
    const dest = destinationPoint(start, 1500, 63);
    expect(distanceM(start, dest)).toBeCloseTo(1500, 3);
    expect(bearingDeg(start, dest)).toBeCloseTo(63, 3);
  });
});

describe('lines', () => {
  // ~2 km due east along latitude 33.3.
  const line = [p(33.3, 44.4), p(33.3, 44.41075), p(33.3, 44.4215)];

  it('measures length and points along', () => {
    expect(lineLengthM(line)).toBeCloseTo(2000, -1);
    expect(distanceM(pointAlong(line, 300), line[0])).toBeCloseTo(300, 0);
    expect(pointAlong(line, -10)).toEqual(line[0]);
    expect(pointAlong(line, 99_999)).toEqual(line[2]);
  });

  it('finds the nearest point on a line', () => {
    const along300 = pointAlong(line, 300);
    const north = destinationPoint(along300, 20, 0);
    const hit = nearestOnLine(line, north);
    expect(hit.alongM).toBeCloseTo(300, -1);
    expect(hit.offsetM).toBeCloseTo(20, 0);
    expect(hit.segmentIndex).toBe(0);
    expect(distanceM(hit.point, along300)).toBeLessThan(1);
    expect(nearestOnLine(line, pointAlong(line, 1500)).segmentIndex).toBe(1);
    expect(nearestOnLine([line[0]], north).alongM).toBe(0);
  });

  it('slices and densifies lines', () => {
    const slice = sliceLine(line, 500, 1500);
    expect(lineLengthM(slice)).toBeCloseTo(1000, -1);
    expect(distanceM(slice[0], pointAlong(line, 500))).toBeLessThan(1);
    const dense = densifyLine(line, 100);
    expect(dense.length).toBeGreaterThanOrEqual(21);
    expect(lineLengthM(dense)).toBeCloseTo(lineLengthM(line), 0);
  });
});

describe('grid keys and bounds', () => {
  it('gives nearby points the same 200 m cell key', () => {
    const a = p(33.3287, 44.4209);
    const centre = destinationPoint(a, 0, 0);
    expect(cellKey(centre)).toBe(cellKey(destinationPoint(centre, 5, 45)));
    expect(cellKey(a)).not.toBe(cellKey(destinationPoint(a, 1000, 0)));
  });

  it('builds a bounding box around a point', () => {
    const b = boundsAround(p(33.3, 44.4), 1000);
    expect(distanceM(p(b.north, 44.4), p(b.south, 44.4))).toBeCloseTo(2000, -1);
  });
});

describe('isInIraq', () => {
  it.each([
    ['Baghdad', 33.3152, 44.3661],
    ['Erbil', 36.1912, 44.0092],
    ['Basra', 30.5085, 47.7804],
    ['Mosul', 36.34, 43.13],
    ['Sulaymaniyah', 35.565, 45.4329],
    ['Duhok', 36.867, 42.988],
    ['Kirkuk', 35.4681, 44.3922],
    ['Najaf', 31.996, 44.3146],
    ['Karbala', 32.6164, 44.0324],
    ['Zakho', 37.144, 42.687],
    ['Al-Faw', 29.98, 48.47],
    ['Umm Qasr', 30.03, 47.95],
    ['Rutba', 33.04, 40.28],
    ['Al-Qaim', 34.37, 41.09],
    ['Halabja', 35.1778, 45.9861],
    ['Khanaqin', 34.35, 45.39],
  ])('%s is in Iraq', (_name, lat, lng) => {
    expect(isInIraq(p(lat, lng))).toBe(true);
  });

  it.each([
    ['Kuwait City', 29.3759, 47.9774],
    ['Kermanshah', 34.3142, 47.065],
    ['Deir ez-Zor', 35.3359, 40.1408],
    ['Arar', 30.9753, 41.0381],
    ['Qamishli', 37.0522, 41.2272],
    ['Khorramshahr', 30.4397, 48.1664],
    ['Rafha', 29.6264, 43.4931],
    ['Ilam', 33.6374, 46.4227],
    ['Silopi', 37.2486, 42.47],
    ['Tehran', 35.6892, 51.389],
    ['Amman', 31.9539, 35.9106],
  ])('%s is not in Iraq', (_name, lat, lng) => {
    expect(isInIraq(p(lat, lng))).toBe(false);
  });
});
