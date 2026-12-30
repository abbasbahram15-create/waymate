import { buildNavigateParams, parseNavigateParams } from './navigate-params';

describe('navigate params', () => {
  it('round-trips a destination with stops and a trip', () => {
    const input = {
      destination: { location: { latitude: 33.3152, longitude: 44.3661 }, name: 'Mansour Mall' },
      waypoints: [
        { location: { latitude: 33.31, longitude: 44.4 }, name: 'Ahmed' },
        { location: { latitude: 33.32, longitude: 44.41 } },
      ],
      tripId: 'trip-1',
    };
    const params = buildNavigateParams(input);
    expect(params).toEqual({
      to: '33.3152,44.3661',
      toName: 'Mansour Mall',
      via: '33.31,44.4;33.32,44.41',
      viaNames: 'Ahmed|',
      tripId: 'trip-1',
    });
    expect(parseNavigateParams(params)).toEqual(input);
  });
  it('a bare destination has only `to`', () => {
    const params = buildNavigateParams({ destination: { location: { latitude: 33.3, longitude: 44.4 } } });
    expect(params).toEqual({ to: '33.3,44.4' });
    expect(parseNavigateParams(params)).toEqual({ destination: { location: { latitude: 33.3, longitude: 44.4 } }, waypoints: [] });
  });
  it.each([{ to: 'abc' }, {}, { to: '33.3' }, { to: '33.3,44.4,1' }, { to: '95,44' }, { to: '33.3,44.4', via: '1,2;x' }])('rejects %j', (params) => {
    expect(parseNavigateParams(params)).toBeNull();
  });
  it('reads the first value of a repeated param', () => {
    expect(parseNavigateParams({ to: ['33.3,44.4', '1,1'] })?.destination.location).toEqual({ latitude: 33.3, longitude: 44.4 });
  });
});
