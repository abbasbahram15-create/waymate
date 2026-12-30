import { createFormat, isolateAuto, isolateLTR } from './format';

/** U+00A0: a common separator, so Arabic-Indic digit groups stay one left-to-right number. */
const NBSP = '\u00A0';

const AT_0730_BAGHDAD = new Date('2026-12-05T04:30:00Z');

describe('createFormat — English', () => {
  const f = createFormat('en', 'auto');

  it('formats distances with sensible rounding', () => {
    expect(f.distance(42)).toBe('40 m');
    expect(f.distance(260)).toBe('250 m');
    expect(f.distance(1234)).toBe('1.2 km');
    expect(f.distance(15400)).toBe('15 km');
  });

  it('formats month and year without a weekday', () => {
    expect(f.monthYear('2026-12-05')).toBe('December 2026');
    expect(createFormat('ar', 'auto').monthYear('2026-12-05')).toBe('كانون الأول ٢٠٢٦');
  });

  it('rounds approximate distances up to 100 m steps', () => {
    expect(f.distance(240, { approximate: true })).toBe('300 m');
    expect(f.distance(30, { approximate: true })).toBe('100 m');
  });

  it('never shows "1.0 km" or negative distances', () => {
    expect(f.distance(1000)).toBe('1 km');
    expect(f.distance(990)).toBe('1 km');
    expect(f.distance(-5)).toBe('0 m');
  });

  it('formats durations', () => {
    expect(f.duration(8 * 60)).toBe('8 min');
    expect(f.duration(65 * 60)).toBe('1 h 5 min');
    expect(f.duration(20)).toBe('1 min');
    expect(f.duration(120 * 60)).toBe('2 h');
  });

  it('formats clock times in Baghdad time, whatever the device zone', () => {
    expect(f.clock(AT_0730_BAGHDAD)).toBe('7:30 AM');
    expect(f.clock('2026-12-05T04:30:00.000Z')).toBe('7:30 AM');
    expect(f.tripTime('19:05')).toBe('7:05 PM');
    expect(f.tripTime('00:15')).toBe('12:15 AM');
    expect(f.tripTime('12:00')).toBe('12:00 PM');
  });

  it('formats IQD without decimals', () => {
    expect(f.currency(3000)).toBe('3,000 IQD');
    expect(f.currency(2500.6)).toBe('2,501 IQD');
  });

  it('formats Iraqi mobile numbers as an LTR island', () => {
    expect(f.phone('+9647701234567')).toBe(isolateLTR('0770 123 4567'));
  });

  it('joins short facts on one line, skipping empty parts', () => {
    expect(f.join(['Tomorrow', undefined, '7:30 AM', false, ''])).toBe('Tomorrow · 7:30 AM');
  });

  it('labels days relative to Baghdad today', () => {
    expect(f.dayLabel('2026-12-06', new Date('2026-12-05T09:00:00Z'))).toBe('Tomorrow');
    expect(f.dayLabel('2026-12-06', new Date('2026-12-06T09:00:00Z'))).toBe('Today');
    // 22:30 UTC on Dec 5 is already Dec 6 in Baghdad.
    expect(f.dayLabel('2026-12-07', new Date('2026-12-05T22:30:00Z'))).toBe('Tomorrow');
    expect(f.dayLabel('2026-12-04', new Date('2026-12-05T09:00:00Z'))).toBe('Yesterday');
    // 2026-12-09 is a Wednesday.
    expect(f.dayLabel('2026-12-09', new Date('2026-12-05T09:00:00Z'))).toBe('Wednesday');
    expect(f.dayLabel('2026-12-15', new Date('2026-12-05T09:00:00Z'))).toBe('Tue 15 Dec');
  });

  it('describes how long ago something happened', () => {
    const now = new Date('2026-12-05T09:00:00Z');
    expect(f.relativeTime(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toBe('5 min ago');
    expect(f.relativeTime(new Date(now.getTime() - 10_000).toISOString(), now)).toBe('Just now');
    expect(f.relativeTime(new Date(now.getTime() - 3 * 3_600_000).toISOString(), now)).toBe('3 h ago');
  });

  it('keeps plain numbers in Western digits', () => {
    expect(f.number(1234567)).toBe('1,234,567');
    expect(f.digits('Seat 3')).toBe('Seat 3');
    expect(f.digits('٢ / ٤')).toBe('2 / 4');
  });

  it('describes upcoming moments and older days', () => {
    const now = new Date('2026-12-05T09:00:00Z');
    expect(f.relativeTime(new Date(now.getTime() + 40_000).toISOString(), now)).toBe('Just now');
    expect(f.relativeTime(new Date(now.getTime() + 10 * 60_000).toISOString(), now)).toBe('in 10 min');
    expect(f.relativeTime(new Date(now.getTime() + 2 * 3_600_000).toISOString(), now)).toBe('in 2 h');
    expect(f.relativeTime('2026-12-04T05:00:00Z', now)).toBe('Yesterday');
    expect(f.relativeTime('2026-12-02T09:00:00Z', now)).toBe('3 days ago');
    expect(f.relativeTime('2026-11-20T09:00:00Z', now)).toBe('Fri 20 Nov');
  });

  it('names weekdays and dates, and formats speed and plates', () => {
    expect(f.weekday(6)).toBe('Saturday');
    expect(f.weekday(6, { short: true })).toBe('Sat');
    expect(f.date('2026-12-15')).toBe('Tue 15 Dec');
    expect(f.speed(62.4)).toBe('62 km/h');
    expect(f.plate(' 12345 B ')).toBe(isolateAuto('12345 B'));
    expect(f.currency(12.5, 'USD')).toBe('12.5 USD');
  });
});

describe('createFormat — Arabic', () => {
  const f = createFormat('ar', 'auto');

  it('uses Arabic-Indic digits and Arabic units', () => {
    expect(f.distance(1234)).toBe('١٫٢ كم');
    expect(f.clock(AT_0730_BAGHDAD)).toBe('٧:٣٠ ص');
    expect(f.currency(3000)).toBe('٣٬٠٠٠ د.ع');
  });

  it('honours the Western digits setting', () => {
    expect(createFormat('ar', 'latn').distance(1234)).toBe('1.2 كم');
  });

  it('converts digits inside free text', () => {
    expect(f.digits('2 / 4')).toBe('٢ / ٤');
    expect(f.number(1234.5, { maximumFractionDigits: 1 })).toBe('١٬٢٣٤٫٥');
  });

  it('uses Arabic words for days, durations and plurals', () => {
    const now = new Date('2026-12-05T09:00:00Z');
    expect(f.dayLabel('2026-12-06', now)).toBe('غداً');
    expect(f.duration(65 * 60)).toBe('١ س ٥ د');
    expect(f.relativeTime('2026-12-03T09:00:00Z', now)).toBe('منذ يومين');
    expect(f.relativeTime('2026-12-02T09:00:00Z', now)).toBe('منذ ٣ أيام');
    expect(f.phone('+9647701234567')).toBe(isolateLTR('0770 123 4567'.replace(/ /g, NBSP)));
  });

  it('joins short facts with the Arabic comma', () => {
    expect(f.join(['غداً', null, '٧:٣٠ ص'])).toBe('غداً، ٧:٣٠ ص');
  });
});

describe('createFormat — Kurdish (Sorani)', () => {
  const f = createFormat('ckb', 'auto');

  it('uses Kurdish period markers and currency', () => {
    expect(f.clock(AT_0730_BAGHDAD)).toBe('٧:٣٠ پ.ن');
    expect(f.currency(3000)).toBe('٣٬٠٠٠ دینار');
  });

  it('joins short facts with the Arabic comma', () => {
    expect(f.join(['سبەینێ', '٧:٣٠ پ.ن'])).toBe('سبەینێ، ٧:٣٠ پ.ن');
  });

  it('uses Kurdish units', () => {
    expect(f.distance(1234)).toBe('١٫٢ کم');
    expect(f.dayLabel('2026-12-06', new Date('2026-12-05T09:00:00Z'))).not.toMatch(/[كي]/);
  });

  it('names the weekday in dates with its full name, never a number word', () => {
    // 2026-12-03 is a Thursday: «پێنجشەممە». «پێنج» alone means "five" and read as a number next to the day.
    expect(f.weekday(4, { short: true })).toBe('پێنجشەممە');
    expect(f.date('2026-12-03')).toBe('پێنجشەممە ٣ کانوونی یەکەم');
    expect(f.dayLabel('2026-12-15', new Date('2026-12-05T09:00:00Z'))).toBe('سێشەممە ١٥ کانوونی یەکەم');
  });
});

describe('createFormat — digits preference', () => {
  it('shows Arabic-Indic digits in English when asked to', () => {
    expect(createFormat('en', 'arab').number(42)).toBe('٤٢');
  });
});

describe('isolateLTR', () => {
  it('wraps text in LEFT-TO-RIGHT ISOLATE … POP DIRECTIONAL ISOLATE', () => {
    expect(isolateLTR('0770')).toBe('⁦' + '0770' + '⁩');
  });
});
