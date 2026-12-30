import { leavesByMs, START_EARLY_MS, START_LATE_MS, startWindowState, tripStartWindow } from './trip-window';

/** Baghdad wall-clock time as ms since epoch (UTC+3, no daylight saving). */
const baghdad = (iso: string) => Date.parse(`${iso}:00+03:00`);

describe('trip start window', () => {
  it('is the whole Baghdad day for a daytime trip', () => {
    const trip = { date: '2026-12-10', departureTime: '07:30', flexMinutes: 15 };
    expect(tripStartWindow(trip)).toEqual({ opensAt: baghdad('2026-12-10T00:00'), closesAt: baghdad('2026-12-11T00:00') });
    expect(startWindowState(trip, baghdad('2026-12-09T23:59'))).toBe('too_early');
    expect(startWindowState(trip, baghdad('2026-12-10T00:00'))).toBe('open');
    expect(startWindowState(trip, baghdad('2026-12-10T23:59'))).toBe('open');
    expect(startWindowState(trip, baghdad('2026-12-11T00:00'))).toBe('too_late');
  });

  it('stays open after midnight for a late-evening trip', () => {
    const trip = { date: '2026-12-10', departureTime: '23:50', flexMinutes: 30 };
    expect(leavesByMs(trip)).toBe(baghdad('2026-12-11T00:20'));
    expect(tripStartWindow(trip).closesAt).toBe(baghdad('2026-12-11T00:20') + START_LATE_MS);
    expect(startWindowState(trip, baghdad('2026-12-11T00:05'))).toBe('open');
    expect(startWindowState(trip, baghdad('2026-12-11T03:19'))).toBe('open');
    expect(startWindowState(trip, baghdad('2026-12-11T03:20'))).toBe('too_late');
  });

  it('opens on the evening before for a trip just after midnight', () => {
    const trip = { date: '2026-12-11', departureTime: '00:30', flexMinutes: 10 };
    expect(tripStartWindow(trip).opensAt).toBe(baghdad('2026-12-11T00:30') - START_EARLY_MS);
    expect(startWindowState(trip, baghdad('2026-12-10T22:29'))).toBe('too_early');
    expect(startWindowState(trip, baghdad('2026-12-10T22:30'))).toBe('open');
    expect(startWindowState(trip, baghdad('2026-12-10T23:45'))).toBe('open');
  });

  it('accepts a database time with seconds', () => {
    const trip = { date: '2026-12-10', departureTime: '23:50:00', flexMinutes: 30 };
    expect(leavesByMs(trip)).toBe(baghdad('2026-12-11T00:20'));
  });
});
