import {
  addDays,
  baghdadParts,
  dayOffset,
  daysBetween,
  formatLocalTime,
  minutesOfDay,
  roundUpToStep,
  timeOfDayOf,
  toInstant,
  todayInBaghdad,
  tomorrowInBaghdad,
  upcomingDates,
  weekdayOf,
} from './time';

describe('time (Asia/Baghdad, UTC+3, no DST)', () => {
  it('uses Baghdad wall time regardless of the device zone', () => {
    // 22:30 UTC on Dec 5 is already 01:30 on Dec 6 in Baghdad.
    const instant = new Date('2026-12-05T22:30:00.000Z');
    expect(baghdadParts(instant)).toEqual({ date: '2026-12-06', time: '01:30', weekday: 0, minutes: 90 });
    expect(todayInBaghdad(instant)).toBe('2026-12-06');
    expect(tomorrowInBaghdad(instant)).toBe('2026-12-07');
  });

  it('just before Baghdad midnight is still the same day', () => {
    const instant = new Date('2026-12-05T20:59:00.000Z'); // 23:59 Baghdad
    expect(todayInBaghdad(instant)).toBe('2026-12-05');
    expect(tomorrowInBaghdad(instant)).toBe('2026-12-06');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(daysBetween('2026-12-05', '2026-12-12')).toBe(7);
  });

  it('knows weekdays (0 = Sunday)', () => {
    expect(weekdayOf('2026-12-05')).toBe(6); // Saturday
    expect(weekdayOf('2026-12-06')).toBe(0); // Sunday
  });

  it('converts Baghdad wall time to an instant', () => {
    expect(toInstant('2026-12-06', '07:30').toISOString()).toBe('2026-12-06T04:30:00.000Z');
  });

  it('computes day offsets and upcoming dates', () => {
    const now = new Date('2026-12-05T09:00:00.000Z');
    expect(dayOffset('2026-12-06', now)).toBe(1);
    expect(dayOffset('2026-12-05', now)).toBe(0);
    expect(upcomingDates(3, now)).toEqual(['2026-12-05', '2026-12-06', '2026-12-07']);
  });

  it('classifies time of day', () => {
    expect(timeOfDayOf('07:30')).toBe('morning');
    expect(timeOfDayOf('12:00')).toBe('afternoon');
    expect(timeOfDayOf('17:00')).toBe('evening');
    expect(timeOfDayOf('02:00')).toBe('evening');
  });

  it('formats and rounds minutes of day', () => {
    expect(minutesOfDay('07:30')).toBe(450);
    expect(formatLocalTime(450)).toBe('07:30');
    expect(formatLocalTime(1440 + 15)).toBe('00:15');
    expect(roundUpToStep(452, 15)).toBe(465);
  });
});
