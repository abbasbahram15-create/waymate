import { distanceM, isInIraq } from '@/utils/geo';

import {
  CURATED_CITIES,
  CURATED_PLACES,
  curatedPlaceToPlace,
  nearestCuratedPlace,
  normalizeForSearch,
  searchCuratedPlaces,
} from './curated-places';

const BAGHDAD_CENTRE = { latitude: 33.3152, longitude: 44.3661 };
const ERBIL_CENTRE = { latitude: 36.1912, longitude: 44.0092 };

describe('curated places data', () => {
  it('has at least 60 places across all nine cities', () => {
    expect(CURATED_PLACES.length).toBeGreaterThanOrEqual(60);
    const cities = new Set(CURATED_PLACES.map((p) => p.city));
    expect([...cities].sort()).toEqual(Object.keys(CURATED_CITIES).sort());
  });

  it('has unique keys, names in all three languages and points inside Iraq near their city', () => {
    const keys = new Set<string>();
    for (const place of CURATED_PLACES) {
      expect(keys.has(place.key)).toBe(false);
      keys.add(place.key);
      expect(place.name.en.trim()).not.toBe('');
      expect(place.name.ar.trim()).not.toBe('');
      expect(place.name.ckb.trim()).not.toBe('');
      expect(isInIraq(place.location)).toBe(true);
      // Every place is near its city's own entry (Umm Qasr, ~52 km from Basra, is the farthest).
      const city = CURATED_PLACES.find((p) => p.key === place.city);
      expect(city).toBeDefined();
      expect(distanceM(place.location, city!.location)).toBeLessThan(55_000);
    }
  });

  it('writes Kurdish with Kurdish letters and Arabic with Arabic letters', () => {
    const arabicKaf = /ك/;
    const arabicYeh = /ي/;
    const kurdishOnly = /[کیەێۆڕڵ]/;
    for (const place of CURATED_PLACES) {
      expect(place.name.ckb).not.toMatch(arabicKaf);
      expect(place.name.ckb).not.toMatch(arabicYeh);
      expect(place.name.ar).not.toMatch(kurdishOnly);
    }
    for (const city of Object.values(CURATED_CITIES)) {
      expect(city.ckb).not.toMatch(arabicKaf);
      expect(city.ckb).not.toMatch(arabicYeh);
    }
  });
});

describe('normalizeForSearch', () => {
  it('folds Arabic and Kurdish letter variants and the article', () => {
    expect(normalizeForSearch('الكرادة')).toBe(normalizeForSearch('كرادة'));
    expect(normalizeForSearch('کەڕادە')).toBe(normalizeForSearch('كەرادە'));
    expect(normalizeForSearch('سلێمانی')).toBe(normalizeForSearch('سليماني'));
    expect(normalizeForSearch('  Al-Mansour  Mall ')).toBe('mansour mall');
  });
});

describe('searchCuratedPlaces', () => {
  it('finds Mansour in English, Arabic and Kurdish', () => {
    for (const q of ['mansour', 'المنصور', 'مەنسوور']) {
      const keys = searchCuratedPlaces(q, { lang: 'en' }).map((p) => p.id);
      expect(keys).toEqual(expect.arrayContaining(['curated:mansour', 'curated:mansour-mall']));
    }
  });

  it('returns places named in the requested language with the city as address', () => {
    const [mall] = searchCuratedPlaces('Mansour Mall', { lang: 'ar' });
    expect(mall).toMatchObject({
      id: 'curated:mansour-mall',
      name: 'مول المنصور',
      address: 'بغداد',
      city: 'بغداد',
      category: 'mall',
      kind: 'search',
    });
    expect(mall.nameLocalized).toEqual({ en: 'Mansour Mall', ar: 'مول المنصور', ckb: 'مەنسوور مۆڵ' });
  });

  it('ranks exact matches first, then nearer places, and honours the limit', () => {
    const nearErbil = searchCuratedPlaces('family mall', { near: ERBIL_CENTRE, lang: 'en' });
    expect(nearErbil.map((p) => p.id).slice(0, 2)).toEqual(['curated:family-mall-erbil', 'curated:family-mall-sulaimani']);
    const airports = searchCuratedPlaces('airport', { near: BAGHDAD_CENTRE, lang: 'en', limit: 3 });
    expect(airports).toHaveLength(3);
    expect(airports[0].id).toBe('curated:baghdad-airport');
  });

  it('returns nothing for blank or unknown queries', () => {
    expect(searchCuratedPlaces('   ', { lang: 'en' })).toEqual([]);
    expect(searchCuratedPlaces('zzzz', { lang: 'en' })).toEqual([]);
  });
});

describe('nearestCuratedPlace', () => {
  it('returns the closest place within the radius, else null', () => {
    const near = nearestCuratedPlace({ latitude: 33.3204, longitude: 44.3527 }, 1000);
    expect(near?.key).toBe('mansour-mall');
    expect(nearestCuratedPlace({ latitude: 31.0, longitude: 41.0 }, 5000)).toBeNull();
  });

  it('converts to a Place with a pin location', () => {
    const entry = nearestCuratedPlace(BAGHDAD_CENTRE, 50_000)!;
    const pin = { latitude: 33.31, longitude: 44.36 };
    const place = curatedPlaceToPlace(entry, 'ckb', 'pin', pin);
    expect(place.location).toEqual(pin);
    expect(place.kind).toBe('pin');
    expect(place.name).toBe(entry.name.ckb);
  });
});
