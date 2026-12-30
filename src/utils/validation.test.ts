import { ServiceError } from '@/services/contracts';

import { normalizeIraqiPhone, parseInput, sanitizeText, schemas } from './validation';

describe('normalizeIraqiPhone', () => {
  it.each([
    '0770 123 4567',
    '٠٧٧٠١٢٣٤٥٦٧',
    '۰۷۷۰۱۲۳۴۵۶۷',
    '+964 770 123 4567',
    '770-123-4567',
    '009647701234567',
    '9647701234567',
    '+9647701234567',
    '+964 (0)770 123 4567',
    '\u200E+964 770 123 4567\u200F',
    '\u2066+964 770 123 4567\u2069',
  ])('normalises %p to E.164', (input) => {
    expect(normalizeIraqiPhone(input)).toBe('+9647701234567');
  });

  it.each(['0612345678', '07701', '', '+1 202 555 0123', '07701234567890', 'phone 07701234567', '+964 670 123 4567'])(
    'rejects %p',
    (input) => {
      expect(normalizeIraqiPhone(input)).toBeNull();
    },
  );

  it('accepts every Iraqi mobile operator prefix (+9647…)', () => {
    expect(normalizeIraqiPhone('0750 123 4567')).toBe('+9647501234567');
    expect(normalizeIraqiPhone('0780 123 4567')).toBe('+9647801234567');
    expect(normalizeIraqiPhone('0790 123 4567')).toBe('+9647901234567');
  });
});

describe('sanitizeText', () => {
  it('trims and strips control and bidi-override characters', () => {
    expect(sanitizeText('  hi\u202Ethere\u0007 ', 140)).toBe('hithere');
    expect(sanitizeText('a\u202Ab\u202Bc\u202Cd\u202De\u2066f\u2067g\u2068h\u2069i', 140)).toBe('abcdefghi');
  });

  it('caps the length', () => {
    expect(sanitizeText('a'.repeat(2000), 1000)).toHaveLength(1000);
  });

  it('never splits a surrogate pair when capping', () => {
    const capped = sanitizeText('ab\u{1F697}\u{1F697}', 3);
    expect(capped).toBe('ab');
    expect(sanitizeText('ab\u{1F697}\u{1F697}', 4)).toBe('ab\u{1F697}');
  });

  it('keeps Arabic and Kurdish text, including the zero-width non-joiner', () => {
    expect(sanitizeText('  سڵاو، چۆنی؟  ', 140)).toBe('سڵاو، چۆنی؟');
    expect(sanitizeText('می\u200Cخواهم', 140)).toBe('می\u200Cخواهم');
  });

  it('normalises to NFC and collapses runs of spaces', () => {
    expect(sanitizeText('Café   Karrada', 140)).toBe('Café Karrada');
  });

  it('turns line breaks into spaces unless multiline', () => {
    expect(sanitizeText('one\ntwo\r\nthree', 140)).toBe('one two three');
    expect(sanitizeText('one\r\ntwo\n\n\n\nthree ', 140, { multiline: true })).toBe('one\ntwo\n\nthree');
  });

  it('removes invisible characters used to hide content', () => {
    expect(sanitizeText('41\u200B11\u2060 22\uFEFF33', 140)).toBe('4111 2233');
  });
});

describe('schemas', () => {
  it('sanitises and caps chat text, and rejects empty messages', () => {
    const parsed = parseInput(schemas.sendMessage, { kind: 'text', text: ` ${'x'.repeat(1200)}\u0000`, clientId: 'c1' });
    expect(parsed.kind === 'text' && parsed.text.length).toBe(1000);
    expect(() => parseInput(schemas.sendMessage, { kind: 'text', text: ' \u202E ', clientId: 'c1' })).toThrow(ServiceError);
  });

  it('throws ServiceError(invalid_input) with the failing field', () => {
    try {
      parseInput(schemas.bookingRequest, { tripId: 't1', seats: 9, pickup: { label: 'Home', location: { latitude: 33.3, longitude: 44.4 } } });
      throw new Error('expected a validation error');
    } catch (e) {
      expect(e).toBeInstanceOf(ServiceError);
      expect((e as ServiceError).code).toBe('invalid_input');
      expect((e as ServiceError).details?.field).toBe('seats');
    }
  });

  it('checks that a report subtype belongs to its type', () => {
    const location = { latitude: 33.3, longitude: 44.4 };
    expect(parseInput(schemas.newReport, { type: 'hazard', subtype: 'hazard_pothole', location }).subtype).toBe('hazard_pothole');
    expect(() => parseInput(schemas.newReport, { type: 'police', subtype: 'hazard_pothole', location })).toThrow(ServiceError);
  });

  it('drops an unknown heading (-1 from GPS) instead of failing', () => {
    const parsed = parseInput(schemas.newReport, { type: 'police', location: { latitude: 33.3, longitude: 44.4 }, heading: -1 });
    expect(parsed.heading).toBeUndefined();
  });

  it('validates names (2–40) after sanitising', () => {
    expect(parseInput(schemas.updateMe, { displayName: '  Noor  Hassan ' }).displayName).toBe('Noor Hassan');
    expect(() => parseInput(schemas.updateMe, { displayName: ' N\u0007 ' })).toThrow(ServiceError);
  });

  it('accepts Arabic-Indic digits in verification codes and phone numbers', () => {
    expect(parseInput(schemas.otpCode, '١٢٣ ٤٥٦')).toBe('123456');
    expect(parseInput(schemas.otpCode, '۱۲۳۴۵۶')).toBe('123456');
    expect(() => parseInput(schemas.otpCode, '12345')).toThrow(ServiceError);
    expect(parseInput(schemas.phone, '٠٧٧٠ ١٢٣ ٤٥٦٧')).toBe('+9647701234567');
    expect(() => parseInput(schemas.phone, '0612345678')).toThrow(ServiceError);
  });

  it('normalises plate digits and strips unknown keys', () => {
    const parsed = parseInput(schemas.driverProfile, {
      vehicle: { make: 'Kia', model: 'Cerato', color: 'white', plate: 'بغداد  ١٢٣٤٥', seats: 4, hasAirConditioning: true, plateMasked: 'x' },
      bases: [{ kind: 'home', exact: { latitude: 33.3, longitude: 44.4 } }],
      preferences: { smokingAllowed: false, luggageOk: true },
    });
    expect(parsed.vehicle.plate).toBe('بغداد 12345');
    expect('plateMasked' in parsed.vehicle).toBe(false);
  });

  it('rejects two bases of the same kind', () => {
    const base = { kind: 'home' as const, exact: { latitude: 33.3, longitude: 44.4 } };
    expect(() =>
      parseInput(schemas.driverProfile, {
        vehicle: { make: 'Kia', model: 'Rio', color: 'white', plate: 'Baghdad 12345', seats: 4, hasAirConditioning: true },
        bases: [base, base],
        preferences: { smokingAllowed: false, luggageOk: true },
      }),
    ).toThrow(ServiceError);
  });

  it('only allows safe image URIs for avatars', () => {
    expect(parseInput(schemas.updateMe, { avatarUrl: 'https://example.com/a.jpg' }).avatarUrl).toBe('https://example.com/a.jpg');
    expect(parseInput(schemas.updateMe, { avatarUrl: null }).avatarUrl).toBeNull();
    expect(() => parseInput(schemas.updateMe, { avatarUrl: 'javascript:alert(1)' })).toThrow(ServiceError);
    expect(() => parseInput(schemas.updateMe, { avatarUrl: 'http://example.com/a.jpg' })).toThrow(ServiceError);
  });

  it('validates trip forms (times, seats, weekdays)', () => {
    const trip = {
      date: '2026-12-06',
      departureTime: '07:30',
      flexMinutes: 10,
      from: { label: 'Karrada', location: { latitude: 33.3, longitude: 44.42 }, baseKind: 'home' },
      to: { label: 'Mansour', location: { latitude: 33.31, longitude: 44.34 } },
      seatsTotal: 3,
      repeatWeekdays: [4, 0, 0, 1],
    };
    expect(parseInput(schemas.newTrip, trip).repeatWeekdays).toEqual([0, 1, 4]);
    expect(() => parseInput(schemas.newTrip, { ...trip, departureTime: '25:00' })).toThrow(ServiceError);
    expect(() => parseInput(schemas.newTrip, { ...trip, date: '2026-02-30' })).toThrow(ServiceError);
    expect(() => parseInput(schemas.newTrip, { ...trip, seatsTotal: 0 })).toThrow(ServiceError);
  });

  it('validates price offers (whole positive amounts)', () => {
    const base = { kind: 'price_offer', clientId: 'c2', priceOffer: { amount: 3000, currency: 'IQD', per: 'seat' } };
    expect(parseInput(schemas.sendMessage, base).kind).toBe('price_offer');
    expect(() => parseInput(schemas.sendMessage, { ...base, priceOffer: { ...base.priceOffer, amount: -5 } })).toThrow(ServiceError);
    expect(() => parseInput(schemas.sendMessage, { ...base, priceOffer: { ...base.priceOffer, amount: 2500.5 } })).toThrow(ServiceError);
  });
});

describe('isoDateTime', () => {
  it.each(['2026-12-10T09:00:00.000Z', '2026-12-10T09:00:00Z', '2026-12-10T12:00:00.123456+03:00', '2026-12-10T09:00Z'])(
    'accepts %p',
    (value) => {
      expect(parseInput(schemas.isoDateTime, value)).toBe(value);
    },
  );

  it.each(['1', '2026', '2026-12-10', '10 Dec 2026', '2026-12-10T09:00:00', '2026-13-45T99:00:00Z', ''])('rejects %p', (value) => {
    expect(() => parseInput(schemas.isoDateTime, value)).toThrow(ServiceError);
  });
});
