import {
  EMERGENCY_NUMBERS,
  defaultEmergencyRegion,
  isInKurdistanRegion,
  primaryEmergencyNumber,
  type EmergencyRegion,
} from './emergency';

const at = (latitude: number, longitude: number) => ({ latitude, longitude });

describe('emergency numbers', () => {
  it('has exactly one primary number per region and ASCII-only dial strings', () => {
    for (const region of Object.keys(EMERGENCY_NUMBERS) as EmergencyRegion[]) {
      expect(EMERGENCY_NUMBERS[region].filter((n) => n.primary)).toHaveLength(1);
      for (const n of EMERGENCY_NUMBERS[region]) expect(n.dial).toMatch(/^[0-9]{3}$/);
    }
  });

  it('uses 911 in federal Iraq and 104 police in the Kurdistan Region', () => {
    expect(primaryEmergencyNumber('federal').dial).toBe('911');
    expect(primaryEmergencyNumber('kurdistan').dial).toBe('104');
    expect(EMERGENCY_NUMBERS.kurdistan.some((n) => n.dial === '911')).toBe(false);
    expect(EMERGENCY_NUMBERS.federal.some((n) => n.dial === '112')).toBe(false);
  });

  it.each([
    ['Erbil', 36.19, 44.01],
    ['Sulaymaniyah', 35.56, 45.43],
    ['Duhok', 36.87, 42.99],
    ['Zakho', 37.14, 42.68],
    ['Halabja', 35.18, 45.98],
    ['Chamchamal', 35.53, 44.83],
    ['Kalar', 34.63, 45.32],
    ['Soran', 36.65, 44.54],
    ['Ranya', 36.25, 44.88],
  ])('%s is in the Kurdistan Region', (_name, lat, lng) => {
    expect(isInKurdistanRegion(at(lat, lng))).toBe(true);
  });

  it.each([
    ['Baghdad', 33.31, 44.36],
    ['Basra', 30.51, 47.81],
    ['Mosul', 36.34, 43.13],
    ['Kirkuk', 35.47, 44.39],
    ['Khanaqin', 34.35, 45.38],
    ['Sinjar', 36.32, 41.86],
    ['Najaf', 32.0, 44.33],
  ])('%s is in federal Iraq', (_name, lat, lng) => {
    expect(isInKurdistanRegion(at(lat, lng))).toBe(false);
  });

  it('picks the region from a real fix first, then from the language', () => {
    expect(defaultEmergencyRegion(at(36.19, 44.01), 'en')).toBe('kurdistan');
    expect(defaultEmergencyRegion(at(33.31, 44.36), 'ckb')).toBe('federal');
    expect(defaultEmergencyRegion(null, 'ckb')).toBe('kurdistan');
    expect(defaultEmergencyRegion(null, 'ar')).toBe('federal');
    expect(defaultEmergencyRegion(null, null)).toBe('federal');
  });
});
