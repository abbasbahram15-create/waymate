import { act, renderHook } from '@testing-library/react-native';

import { useLocationStore } from '@/stores/location-store';

import { fixtureRoute } from './engine/test-route';
import { DEMO_SPEED_KMH, useDemoDrive } from './use-demo-drive';

const route = fixtureRoute();

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  useLocationStore.getState().setSimulated(null);
});

describe('useDemoDrive', () => {
  it('feeds simulated positions once a second and clears them on exit', async () => {
    const { unmount } = await renderHook(() => useDemoDrive(route, true));
    const first = useLocationStore.getState().simulated;
    expect(first?.source).toBe('simulated');
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    const later = useLocationStore.getState().simulated;
    expect(later?.coords.longitude).toBeGreaterThan(first?.coords.longitude ?? 0);
    await unmount();
    expect(useLocationStore.getState().simulated).toBeNull();
  });
  it('runs faster than real driving so a demo reaches arrival quickly', () => {
    expect(DEMO_SPEED_KMH).toBeGreaterThanOrEqual(100);
  });
  it('does nothing when disabled', async () => {
    await renderHook(() => useDemoDrive(route, false));
    expect(useLocationStore.getState().simulated).toBeNull();
  });
});
