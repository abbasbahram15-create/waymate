/**
 * Place search (plan F2): debounced 250 ms, at least 2 characters, curated places when the search
 * service is unreachable (Review Focus 4: "curated places stay searchable"); reverse geocoding falls back
 * to the nearest curated place.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as servicesModule from '@/services';
import { useSettingsStore } from '@/stores/settings-store';

import { ServiceError } from '../contracts';
import type { LatLng, Place } from '../types';
import { clearTestClients, queryWrapper } from './testing';
import { cleanQuery, SEARCH_DEBOUNCE_MS, usePlaceSearch, useReverseGeocode } from './use-places';

jest.mock('@/services', () => {
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  return { ...contracts, services: { geocoding: { search: jest.fn(), reverse: jest.fn() } } };
});

const geocoding = jest.mocked(servicesModule.services.geocoding);

const BAGHDAD: LatLng = { latitude: 33.3287, longitude: 44.4209 };
const place = (id: string, name: string): Place => ({ id, name, location: BAGHDAD, kind: 'search' });
const offline = () => new ServiceError('network', 'Photon unreachable', { details: { reason: 'timeout' } });

beforeEach(() => {
  useSettingsStore.getState().setLanguage('en');
});

afterEach(() => {
  jest.useRealTimers();
  geocoding.search.mockReset();
  geocoding.reverse.mockReset();
  clearTestClients();
});

describe('usePlaceSearch', () => {
  it('searches 250 ms after the last keystroke, once, with the cleaned query', async () => {
    jest.useFakeTimers();
    geocoding.search.mockResolvedValue([place('osm:N1', 'Mansour')]);
    const { wrapper } = queryWrapper();
    const hook = await renderHook(({ q }: { q: string }) => usePlaceSearch(q, { near: BAGHDAD }), {
      wrapper,
      initialProps: { q: '' },
    });

    await hook.rerender({ q: 'ma' });
    await act(async () => jest.advanceTimersByTime(100));
    await hook.rerender({ q: 'man' });
    await act(async () => jest.advanceTimersByTime(100));
    await hook.rerender({ q: '  Mansour ' });
    await act(async () => jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
    expect(geocoding.search).not.toHaveBeenCalled();

    await act(async () => jest.advanceTimersByTime(1));
    await waitFor(() => expect(hook.result.current.data?.places).toHaveLength(1));
    expect(geocoding.search).toHaveBeenCalledTimes(1);
    expect(geocoding.search).toHaveBeenCalledWith('mansour', { near: BAGHDAD, lang: 'en', limit: undefined });
    expect(hook.result.current.data?.offline).toBe(false);
    await hook.unmount();
  });

  it('searches a query that is already there when the screen opens at once', async () => {
    jest.useFakeTimers();
    geocoding.search.mockResolvedValue([place('osm:N2', 'Karrada')]);
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => usePlaceSearch('Karrada'), { wrapper });

    await waitFor(() => expect(hook.result.current.data?.places).toHaveLength(1));
    expect(geocoding.search).toHaveBeenCalledWith('karrada', { near: undefined, lang: 'en', limit: undefined });
    await hook.unmount();
  });

  it('does not search with fewer than 2 characters', async () => {
    jest.useFakeTimers();
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => usePlaceSearch(' m '), { wrapper });
    await act(async () => jest.advanceTimersByTime(1000));

    expect(geocoding.search).not.toHaveBeenCalled();
    expect(hook.result.current.fetchStatus).toBe('idle');
    expect(hook.result.current.data).toBeUndefined();
    await hook.unmount();
  });

  it('shows curated places, marked offline, when the search service is unreachable', async () => {
    geocoding.search.mockRejectedValue(offline());
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => usePlaceSearch('mansour', { near: BAGHDAD }), { wrapper });

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    const result = hook.result.current.data;
    expect(result?.offline).toBe(true);
    expect(result?.places[0]).toMatchObject({ id: 'curated:mansour', name: 'Mansour', city: 'Baghdad' });
    expect(result?.places.map((p) => p.id)).toContain('curated:mansour-mall');
    await hook.unmount();
  });

  it('finds curated places by their Arabic and Kurdish names, in the app language', async () => {
    useSettingsStore.getState().setLanguage('ckb');
    geocoding.search.mockRejectedValue(offline());
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => usePlaceSearch('المنصور'), { wrapper });

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data?.places[0]).toMatchObject({ id: 'curated:mansour', name: 'مەنسوور', city: 'بەغدا' });
    await hook.unmount();
  });

  it('reports other errors instead of hiding them', async () => {
    geocoding.search.mockRejectedValue(new ServiceError('invalid_input'));
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => usePlaceSearch('mansour'), { wrapper });

    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect(hook.result.current.error).toMatchObject({ code: 'invalid_input' });
    await hook.unmount();
  });
});

describe('useReverseGeocode', () => {
  it('names a point with the service when it is reachable', async () => {
    geocoding.reverse.mockResolvedValue(place('osm:W7', 'Saadoun Street'));
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => useReverseGeocode({ latitude: 33.3212345678, longitude: 44.4198765432 }), { wrapper });

    await waitFor(() => expect(hook.result.current.data?.name).toBe('Saadoun Street'));
    expect(geocoding.reverse).toHaveBeenCalledWith({ latitude: 33.32123, longitude: 44.41988 }, 'en');
    await hook.unmount();
  });

  it('offline, uses the nearest curated place within 3 km, else nothing', async () => {
    geocoding.reverse.mockRejectedValue(offline());
    const { wrapper } = queryWrapper();
    const near = { latitude: 33.3279, longitude: 44.4095 };
    const hook = await renderHook(({ at }: { at: LatLng }) => useReverseGeocode(at), { wrapper, initialProps: { at: near } });

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data).toMatchObject({ id: 'curated:tahrir-square', kind: 'pin', location: near });

    // The western desert: no curated place within 3 km.
    await hook.rerender({ at: { latitude: 33.0383, longitude: 40.2844 } });
    await waitFor(() => expect(hook.result.current.data).toBeNull());
    await hook.unmount();
  });

  it('is idle without a point', async () => {
    const { wrapper } = queryWrapper();
    const hook = await renderHook(() => useReverseGeocode(null), { wrapper });
    expect(hook.result.current.fetchStatus).toBe('idle');
    expect(geocoding.reverse).not.toHaveBeenCalled();
    await hook.unmount();
  });
});

describe('cleanQuery', () => {
  it('trims, joins spaces and lower-cases, so equal searches share one cache entry', () => {
    expect(cleanQuery('  Mansour   Mall ')).toBe('mansour mall');
    expect(cleanQuery('المنصور')).toBe('المنصور');
  });
});
