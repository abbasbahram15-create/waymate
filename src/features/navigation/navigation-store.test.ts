import type { Place, Route } from '@/services/types';

import { selectSelectedRoute, useNavigationStore } from './navigation-store';

const place: Place = { id: 'p', name: 'Mansour', location: { latitude: 33.3, longitude: 44.3 } };
const route = (id: string): Route => ({ id, geometry: [], distanceM: 1, durationS: 1, steps: [], summary: '', source: 'mock' });

afterEach(() => useNavigationStore.getState().clear());

describe('navigation store', () => {
  it('selects the first route by default and keeps a valid selection', () => {
    const s = useNavigationStore.getState();
    s.setDestination(place, { latitude: 33, longitude: 44 });
    s.setRoutes([route('a'), route('b')]);
    expect(selectSelectedRoute(useNavigationStore.getState())?.id).toBe('a');
    s.selectRoute('b');
    s.setRoutes([route('a'), route('b')]);
    expect(useNavigationStore.getState().selectedRouteId).toBe('b');
    s.selectRoute('zzz');
    expect(useNavigationStore.getState().selectedRouteId).toBe('b');
  });
  it('a new destination drops the old routes', () => {
    const s = useNavigationStore.getState();
    s.setDestination(place);
    s.setRoutes([route('a')]);
    s.setDestination({ ...place, id: 'q' });
    expect(useNavigationStore.getState().routes).toEqual([]);
  });
});
