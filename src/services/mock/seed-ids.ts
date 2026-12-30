/**
 * Stable ids of the seeded demo world, for tests, screenshot scripts and deep links.
 * Trip ids encode the day offset from the seed date (1 = tomorrow) and the slot (am/pm).
 */

/** Same value as `DEMO_USER_ID` in `src/services/bootstrap.ts` (pinned by a test). */
export const DEMO_USER_ID = 'demo-me';
/** Phone number of the seeded demo user; signing in with it returns the demo user. */
export const DEMO_PHONE = '+9647700000000';

export const SEED_IDS = {
  me: DEMO_USER_ID,
  drivers: {
    ahmed: 'drv-ahmed',
    karwan: 'drv-karwan',
    mustafa: 'drv-mustafa',
    zainab: 'drv-zainab',
    hussein: 'drv-hussein',
    dilshad: 'drv-dilshad',
    ali: 'drv-ali',
    haider: 'drv-haider',
    shilan: 'drv-shilan',
    omar: 'drv-omar',
    yousif: 'drv-yousif',
    rebwar: 'drv-rebwar',
  },
  riders: {
    sara: 'rdr-sara',
    hawre: 'rdr-hawre',
    fatima: 'rdr-fatima',
    rawa: 'rdr-rawa',
    maryam: 'rdr-maryam',
    bilal: 'rdr-bilal',
    lana: 'rdr-lana',
    yasir: 'rdr-yasir',
    dunya: 'rdr-dunya',
    kamal: 'rdr-kamal',
  },
  trips: {
    /** Ahmed, tomorrow morning: my confirmed booking (3,000 IQD per seat agreed in chat). */
    ahmedTomorrowMorning: 'trip-ahmed-1-am',
    /** Mustafa, tomorrow evening: my requested booking (2 seats). */
    mustafaTomorrowEvening: 'trip-mustafa-1-pm',
    /** Karwan, tomorrow morning: free seats, nobody booked (good for booking flows). */
    karwanTomorrowMorning: 'trip-karwan-1-am',
  },
  bookings: {
    confirmed: 'bk-me-ahmed',
    requested: 'bk-me-mustafa',
  },
  threads: {
    ahmed: 'th-ahmed',
    mustafa: 'th-mustafa',
    tripGroup: 'th-trip-ahmed-1-am',
  },
  /** Seeded only when the demo user is also a driver (`signInDemoUser({ driver: true })`). */
  myDriver: {
    tomorrowMorning: 'trip-me-1-am',
    tomorrowEvening: 'trip-me-1-pm',
    requests: ['bk-hawre-me', 'bk-maryam-me'],
    confirmed: 'bk-bilal-me',
  },
  /** My own seeded road report. */
  myReport: 'rep-mine',
} as const;

/** Id of a seeded driver's trip: day offset from the seed date and morning/evening slot. */
export function seedTripId(driverKey: string, dayOffset: number, slot: 'am' | 'pm'): string {
  return `trip-${driverKey}-${dayOffset}-${slot}`;
}

/** Id of a seeded driver from their key in `names.ts` (matches `SEED_IDS.drivers`). */
export function driverIdOf(key: string): string {
  return `drv-${key}`;
}

/** Id of a seeded rider from their key in `names.ts` (matches `SEED_IDS.riders`). */
export function riderIdOf(key: string): string {
  return `rdr-${key}`;
}
