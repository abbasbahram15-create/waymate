import { setLogSink } from '@/utils/logger';

import { isServiceError } from '../contracts';
import type { LatLng, ServiceErrorCode } from '../types';
import abadan from './__fixtures__/photon-search-abadan.json';
import mansour from './__fixtures__/photon-search-mansour.json';
import reverseMall from './__fixtures__/photon-reverse-mansour-mall.json';
import { createHttpClient } from './http';
import { createPhotonGeocoding } from './photon-geocoding';

const BAGHDAD: LatLng = { latitude: 33.3152, longitude: 44.3661 };
const MALL: LatLng = { latitude: 33.32028, longitude: 44.35284 };

beforeAll(() => setLogSink(() => {}));
afterAll(() => setLogSink(null));

async function expectCode(promise: Promise<unknown>, code: ServiceErrorCode): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(isServiceError(error) ? error.code : error).toBe(code);
}

function geocodingWith(body: unknown, fallback?: 'curated' | 'none') {
  const fetchMock = jest.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => body }) as Response);
  const geocoding = createPhotonGeocoding({ baseUrl: 'https://photon.test', http: createHttpClient({ fetch: fetchMock }), fallback });
  return { geocoding, fetchMock };
}

function offlineGeocoding(fallback?: 'curated' | 'none') {
  const fetchMock = jest.fn(async (_url: string): Promise<Response> => {
    throw new TypeError('Network request failed');
  });
  return createPhotonGeocoding({ baseUrl: 'https://photon.test', http: createHttpClient({ fetch: fetchMock }), fallback });
}

describe('createPhotonGeocoding.search', () => {
  it('maps a recorded Photon response to places with osm ids, biased to the given point', async () => {
    const { geocoding, fetchMock } = geocodingWith(mansour);
    const places = await geocoding.search('mansour', { near: BAGHDAD, lang: 'en' });

    // The curated "Mansour" (exact match) is boosted to the top; its OSM twin is dropped.
    expect(places[0].id).toBe('curated:mansour');
    expect(places.some((p) => p.id === 'osm:N12044401997')).toBe(false);
    const mall = places.find((p) => p.name === 'Mansour Mall');
    expect(mall).toBeDefined();
    expect(places.every((p) => p.id.startsWith('osm:') || p.id.startsWith('curated:'))).toBe(true);
    const cinema = places.find((p) => p.id === 'osm:W82685715');
    expect(cinema).toEqual({
      id: 'osm:W82685715',
      name: 'Mansour Cinema And Theater',
      address: 'Yafa Street, Al-Karkh Central Subdistrict, Baghdad',
      location: { latitude: 33.3088394, longitude: 44.3835223 },
      kind: 'search',
      category: 'theatre',
      city: 'Baghdad',
    });
    expect(places.length).toBeLessThanOrEqual(10);

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://photon.test/api');
    expect(url.searchParams.get('q')).toBe('mansour');
    // The bias point is rounded to ~100 m so nearby searches share the cache.
    expect(url.searchParams.get('lat')).toBe('33.315');
    expect(url.searchParams.get('lon')).toBe('44.366');
    expect(url.searchParams.get('lang')).toBe('en');
    expect(url.searchParams.get('bbox')).toBe('38.79,29.06,48.61,37.38');
  });

  it('asks for default (local) names in Arabic and Kurdish', async () => {
    const { geocoding, fetchMock } = geocodingWith({ type: 'FeatureCollection', features: [] });
    await geocoding.search('المنصور', { lang: 'ar' });
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('lang')).toBe('default');
  });

  it('drops results outside Iraq (Abadan, Iran is inside the bounding box)', async () => {
    const { geocoding } = geocodingWith(abadan);
    await expect(geocoding.search('abadan', { lang: 'en' })).resolves.toEqual([]);
  });

  it('gives curated results for "mansour" when fetch rejects', async () => {
    const places = await offlineGeocoding().search('mansour', { near: BAGHDAD, lang: 'en' });
    expect(places.map((p) => p.id)).toEqual(expect.arrayContaining(['curated:mansour', 'curated:mansour-mall']));
    expect(places[0].id).toBe('curated:mansour');
  });

  it('rethrows network errors when the curated fallback is off', async () => {
    await expectCode(offlineGeocoding('none').search('mansour', { lang: 'en' }), 'network');
  });

  it('validates the query', async () => {
    const { geocoding, fetchMock } = geocodingWith(mansour);
    await expectCode(geocoding.search('', { lang: 'en' }), 'invalid_input');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('createPhotonGeocoding.reverse', () => {
  it('labels a point with the nearest OSM object, keeping the point', async () => {
    const { geocoding, fetchMock } = geocodingWith(reverseMall);
    const place = await geocoding.reverse(MALL, 'en');
    expect(place).toEqual({
      id: 'osm:W1167428601',
      name: 'Mansour Mall',
      address: "Ahmed 'rabi Street, Al-Mansour Subdistrict, Baghdad",
      location: MALL,
      kind: 'pin',
      category: 'mall',
      city: 'Baghdad',
    });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/reverse');
    expect(url.searchParams.get('lat')).toBe('33.32028');
    expect(url.searchParams.get('limit')).toBe('1');
  });

  it('returns null outside Iraq without calling Photon', async () => {
    const { geocoding, fetchMock } = geocodingWith(reverseMall);
    await expect(geocoding.reverse({ latitude: 30.36, longitude: 48.26 }, 'en')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the nearest curated place when offline', async () => {
    const place = await offlineGeocoding().reverse(MALL, 'ckb');
    expect(place).toMatchObject({ id: 'curated:mansour-mall', name: 'مەنسوور مۆڵ', kind: 'pin', location: MALL });
    await expect(offlineGeocoding().reverse({ latitude: 31.5, longitude: 41.5 }, 'en')).resolves.toBeNull();
  });
});
