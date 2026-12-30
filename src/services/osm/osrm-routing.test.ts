import { distanceM } from '@/utils/geo';
import { setLogSink } from '@/utils/logger';

import { isServiceError } from '../contracts';
import type { LatLng, ServiceErrorCode } from '../types';
import roundabout from './__fixtures__/osrm-route-roundabout.json';
import twoSteps from './__fixtures__/osrm-route-two-steps.json';
import via from './__fixtures__/osrm-route-via.json';
import { createHttpClient } from './http';
import { createOsrmRouting, type OsrmResponse } from './osrm-routing';

const PALESTINE_ST_A: LatLng = { latitude: 33.345437, longitude: 44.434567 };
const PALESTINE_ST_B: LatLng = { latitude: 33.348498, longitude: 44.430647 };
const PALESTINE_ST_MID: LatLng = { latitude: 33.347064, longitude: 44.432493 };

async function expectCode(promise: Promise<unknown>, code: ServiceErrorCode): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(isServiceError(error) ? error.code : error).toBe(code);
}

function routingWith(body: unknown, status = 200) {
  const fetchMock = jest.fn(async (_url: string) => ({ ok: status === 200, status, json: async () => body }) as Response);
  const routing = createOsrmRouting({ baseUrl: 'https://osrm.test', http: createHttpClient({ fetch: fetchMock }) });
  return { routing, fetchMock };
}

function offlineRouting() {
  const fetchMock = jest.fn(async (_url: string): Promise<Response> => {
    throw new TypeError('Network request failed');
  });
  return createOsrmRouting({ baseUrl: 'https://osrm.test', http: createHttpClient({ fetch: fetchMock }) });
}

beforeAll(() => setLogSink(() => {}));
afterAll(() => setLogSink(null));

describe('createOsrmRouting', () => {
  it('maps a recorded 2-step OSRM route to a Route', async () => {
    const { routing, fetchMock } = routingWith(twoSteps);
    const [route, ...rest] = await routing.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B });
    expect(rest).toEqual([]);
    expect(route.source).toBe('osrm');
    expect(route.distanceM).toBe(Math.round(twoSteps.routes[0].distance));
    expect(route.durationS).toBe(Math.round(twoSteps.routes[0].duration));
    expect(route.summary).toBe('شارع فلسطين');
    expect(route.geometry.length).toBe(twoSteps.routes[0].geometry.coordinates.length);
    expect(route.geometry[0]).toEqual({ latitude: 33.345437, longitude: 44.434567 });
    expect(route.steps.map((s) => s.maneuver.type)).toEqual(['depart', 'arrive']);
    const [depart, arrive] = route.steps;
    expect(depart).toMatchObject({ name: 'شارع فلسطين', ref: '20', distanceM: Math.round(twoSteps.routes[0].legs[0].steps[0].distance) });
    expect(depart.maneuver).toEqual({ type: 'depart', location: PALESTINE_ST_A, bearingBefore: 0, bearingAfter: 314 });
    expect(depart.geometry[0]).toEqual(PALESTINE_ST_A);
    expect(arrive.maneuver.location).toEqual(PALESTINE_ST_B);

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://osrm.test/route/v1/driving/44.434567,33.345437;44.430647,33.348498');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      steps: 'true',
      geometries: 'geojson',
      overview: 'full',
      alternatives: 'false',
      annotations: 'false',
    });
  });

  it('maps roundabout maneuvers with modifier and exit number', async () => {
    const { routing } = routingWith(roundabout);
    const [route] = await routing.route({
      origin: { latitude: 35.472877, longitude: 44.392401 },
      destination: { latitude: 35.472429, longitude: 44.3987 },
    });
    const enter = route.steps.find((s) => s.maneuver.type === 'roundabout');
    expect(enter?.maneuver).toMatchObject({ modifier: 'slight right', exit: 2, bearingBefore: 95, bearingAfter: 119 });
    expect(route.steps.map((s) => s.maneuver.type)).toEqual(['depart', 'new name', 'roundabout', 'exit roundabout', 'arrive']);
    expect(route.steps[1].maneuver.modifier).toBe('straight');
    expect(route.steps[0].ref).toBeUndefined();
  });

  it('keeps both legs of a route with a stop and asks OSRM for the stop', async () => {
    const { routing, fetchMock } = routingWith(via);
    const [route] = await routing.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B, waypoints: [PALESTINE_ST_MID], heading: 314.4 });
    expect(route.steps.map((s) => s.maneuver.type)).toEqual(['depart', 'arrive', 'depart', 'arrive']);
    expect(route.summary).toBe('شارع فلسطين');
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/route/v1/driving/44.434567,33.345437;44.432493,33.347064;44.430647,33.348498');
    expect(url.searchParams.get('bearings')).toBe('314,45;;');
    expect(url.searchParams.get('alternatives')).toBe('false');
  });

  it('asks for up to two alternatives and reads lanes', async () => {
    const best = twoSteps.routes[0];
    const withLanes = {
      ...best,
      legs: best.legs.map((leg) => ({
        ...leg,
        steps: leg.steps.map((step, i) =>
          i === 0
            ? {
                ...step,
                intersections: [
                  { ...step.intersections[0], lanes: [{ indications: ['left'], valid: false }, { indications: ['straight'], valid: true }] },
                ],
              }
            : step,
        ),
      })),
    };
    const body = { ...twoSteps, routes: [best, withLanes, best, best] } as OsrmResponse;
    const { routing, fetchMock } = routingWith(body);
    const routes = await routing.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B, alternatives: true });
    expect(routes).toHaveLength(3);
    expect(new Set(routes.map((r) => r.id)).size).toBe(3);
    expect(routes[1].steps[0].lanes).toEqual([
      { indications: ['left'], valid: false },
      { indications: ['straight'], valid: true },
    ]);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('alternatives')).toBe('2');
  });

  it('gives a straight-line fallback route when fetch rejects', async () => {
    const routing = offlineRouting();
    const routes = await routing.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B, waypoints: [PALESTINE_ST_MID], alternatives: true });
    expect(routes).toHaveLength(1);
    const [route] = routes;
    expect(route.source).toBe('fallback');
    expect(route.steps.map((s) => s.maneuver.type)).toEqual(['depart', 'arrive', 'depart', 'arrive']);
    expect(route.geometry[0]).toEqual(PALESTINE_ST_A);
    expect(route.geometry[route.geometry.length - 1]).toEqual(PALESTINE_ST_B);
    const straight = distanceM(PALESTINE_ST_A, PALESTINE_ST_MID) + distanceM(PALESTINE_ST_MID, PALESTINE_ST_B);
    expect(Math.abs(route.distanceM - straight)).toBeLessThan(2);
    expect(route.durationS).toBeGreaterThan(0);
  });

  it('falls back on HTTP errors (e.g. the demo server rate-limiting) but reports impossible routes', async () => {
    const { routing: limited } = routingWith({ message: 'Too Many Requests' }, 429);
    const [route] = await limited.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B });
    expect(route.source).toBe('fallback');

    const { routing: noRoute } = routingWith({ code: 'NoRoute', message: 'Impossible route between points' }, 400);
    await expectCode(noRoute.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B }), 'not_found');
  });

  it('rethrows network errors when the fallback is turned off, and validates input', async () => {
    const fetchMock = jest.fn(async (_url: string): Promise<Response> => {
      throw new TypeError('offline');
    });
    const strict = createOsrmRouting({ baseUrl: 'https://osrm.test', http: createHttpClient({ fetch: fetchMock }), fallback: 'none' });
    await expectCode(strict.route({ origin: PALESTINE_ST_A, destination: PALESTINE_ST_B }), 'network');
    await expectCode(strict.route({ origin: { latitude: 200, longitude: 0 }, destination: PALESTINE_ST_B }), 'invalid_input');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
