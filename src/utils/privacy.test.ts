import { destinationPoint, distanceM } from './geo';
import { firstName, maskPhone, maskPlate, publicAlias, roundDistance, snapToGrid } from './privacy';

describe('snapToGrid', () => {
  const karrada = { latitude: 33.2983, longitude: 44.4209 };

  it('maps two points 100 m apart inside one 500 m cell to the same point', () => {
    const centre = snapToGrid(karrada, 500);
    const a = destinationPoint(centre, 50, 90);
    const b = destinationPoint(centre, 50, 270);
    expect(distanceM(a, b)).toBeCloseTo(100, 0);
    expect(snapToGrid(a, 500)).toEqual(centre);
    expect(snapToGrid(b, 500)).toEqual(centre);
  });

  it('keeps the snapped point within the cell and is idempotent', () => {
    for (let i = 0; i < 50; i++) {
      const p = destinationPoint(karrada, i * 97, i * 37);
      const snapped = snapToGrid(p, 500);
      expect(distanceM(p, snapped)).toBeLessThanOrEqual(500 * Math.SQRT1_2 + 1);
      expect(snapToGrid(snapped, 500)).toEqual(snapped);
    }
  });

  it('separates points in different cells', () => {
    const centre = snapToGrid(karrada, 300);
    expect(snapToGrid(destinationPoint(centre, 400, 0), 300)).not.toEqual(centre);
  });
});

describe('masking', () => {
  it('masks all but the last two plate digits', () => {
    expect(maskPlate('Baghdad 123456')).toBe('Baghdad ••••56');
    expect(maskPlate('بغداد ١٢٣٤٥')).toBe('بغداد •••45');
    expect(maskPlate('12')).toBe('•2');
  });

  it('masks phone numbers', () => {
    expect(maskPhone('+9647701234567')).toBe('0770 ••• ••67');
  });

  it('builds public aliases without surnames', () => {
    expect(firstName('Noor Hassan')).toBe('Noor');
    expect(publicAlias('Noor Hassan')).toBe('Noor H.');
    expect(publicAlias('أحمد العبيدي')).toBe('أحمد ع.');
    expect(publicAlias('Karwan')).toBe('Karwan');
  });
});

describe('roundDistance', () => {
  it('rounds to 100 m steps and never reports less than one step', () => {
    expect(roundDistance(30)).toBe(100);
    expect(roundDistance(240)).toBe(200);
    expect(roundDistance(260)).toBe(300);
    expect(roundDistance(1234)).toBe(1200);
    expect(roundDistance(1234, 500)).toBe(1000);
  });
});
