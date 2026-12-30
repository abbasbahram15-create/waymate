import { services } from '@/services';
import { useLocationStore, type Fix } from '@/stores/location-store';
import { useSessionStore } from '@/stores/session-store';

import { SHARE_IDLE_MS, SHARE_MOVING_MS, shouldShare, startLocationSharing } from './share-location';

const fix = (latitude: number, longitude = 44.4): Fix => ({ coords: { latitude, longitude }, timestamp: 0, source: 'gps' });
// ~111 m per 0.001° of latitude.
const HERE = fix(33.3);
const NEAR = fix(33.30001); // ~1 m
const FAR = fix(33.301); // ~111 m

describe('shouldShare', () => {
  it('sends the first fix, then only after moving for a while, or once a minute', () => {
    expect(shouldShare(null, HERE, 0)).toBe(true);
    const last = { at: 0, fix: HERE };
    expect(shouldShare(last, FAR, SHARE_MOVING_MS - 1)).toBe(false);
    expect(shouldShare(last, FAR, SHARE_MOVING_MS)).toBe(true);
    expect(shouldShare(last, NEAR, SHARE_MOVING_MS)).toBe(false);
    expect(shouldShare(last, NEAR, SHARE_IDLE_MS)).toBe(true);
  });
});

describe('startLocationSharing', () => {
  let spy: jest.SpyInstance;
  let now = 0;

  beforeEach(() => {
    now = 1_000_000;
    spy = jest.spyOn(services.presence, 'updateMyLocation').mockResolvedValue(undefined);
    useLocationStore.setState({ gps: null, simulated: null });
    useSessionStore.getState().setSignedOut();
  });
  afterEach(() => spy.mockRestore());

  it('shares real GPS fixes only while signed in', () => {
    const stop = startLocationSharing(() => now);
    useLocationStore.setState({ gps: HERE });
    expect(spy).not.toHaveBeenCalled();

    useSessionStore.getState().setSignedIn('u1');
    expect(spy).toHaveBeenCalledWith(HERE.coords, undefined, undefined);

    // A simulated demo drive is not my position.
    useLocationStore.setState({ simulated: { ...FAR, source: 'simulated' } });
    now += SHARE_MOVING_MS;
    expect(spy).toHaveBeenCalledTimes(1);

    useLocationStore.setState({ gps: { ...FAR, heading: 90, speedKmh: 40 } });
    expect(spy).toHaveBeenLastCalledWith(FAR.coords, 90, 40);

    stop();
    now += SHARE_IDLE_MS;
    useLocationStore.setState({ gps: HERE });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
