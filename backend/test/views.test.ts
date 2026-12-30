/**
 * Shared views and operations (backend/src/views, backend/src/ops), straight on the database with SQL fixtures:
 * - privacy of each view for the owner, other people, riders on the trip and blocked people;
 * - names of deleted accounts and names in system messages in en / ar / ckb;
 * - message status per viewer; `buildEvent` dropping what the reader may not see; batched loading;
 * - booking, trip and offer state changes with their system messages, events, locks and conflicts.
 */
import { randomUUID } from 'node:crypto';

import type { ID, LanguageCode, LatLng, TripStatus } from '@/services/types';
import { carColors } from '@/theme/tokens';
import { distanceM } from '@/utils/geo';
import { maskPlate, snapToGrid } from '@/utils/privacy';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RequestContext } from '../src/core/context';
import type { EventRef } from '../src/core/events';
import {
  acceptOffer,
  addMessage,
  addReputation,
  cancelBookingRecord,
  cancelTripRecord,
  completeTripRecord,
  confirmBooking,
  declineBooking,
  declineOffer,
  ensureDirectThread,
  ensureGroupThread,
  markThreadRead,
  pickUpRecord,
  postSystem,
  recordDriverPosition,
  startTripRecord,
  withdrawPendingOffers,
} from '../src/ops';
import {
  buildBookingContexts,
  buildBookings,
  buildDrivers,
  buildEvent,
  buildEvents,
  buildLiveTrip,
  buildMe,
  buildMessages,
  buildMyDriverProfile,
  buildProfiles,
  buildReports,
  buildReviews,
  buildThreads,
  buildTrips,
  buildVisibleReports,
  etaSeconds,
  nameOf,
  resolveUserRef,
  shortNameOf,
} from '../src/views';
import { loadLastMessages } from '../src/views/rows';
import {
  HOME_EXACT,
  insertBlock,
  insertBooking,
  insertDriver,
  insertMessage,
  insertReport,
  insertThanks,
  insertThread,
  insertTrip,
  insertUser,
  insertVote,
  offset,
  PICKUP_EXACT,
  PICKUP_LABEL,
  setLastRead,
  type StoredEvent,
  takeEvents,
  TRIP_FROM_EXACT,
  TRIP_FROM_LABEL,
  TRIP_TO_EXACT,
  withContext,
  WORK_EXACT,
} from './fixtures';
import { createTestBackend, expectServiceError, KARRADA, MANSOUR, type TestBackend, THURSDAY_NOON } from './harness';

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api.close();
});
beforeEach(async () => {
  await api.reset();
  api.clock.set(THURSDAY_NOON);
});

const LANGS: LanguageCode[] = ['en', 'ar', 'ckb'];
/** Sara's stored photo (`avatar:<id>`) and the address other people load it from (the test server's PUBLIC_URL). */
const SARA_AVATAR_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const SARA_AVATAR = { stored: `avatar:${SARA_AVATAR_ID}`, url: `http://api.test/v1/avatars/${SARA_AVATAR_ID}` };
const DELETED: Record<LanguageCode, string> = { en: 'Deleted user', ar: 'مستخدم محذوف', ckb: 'بەکارهێنەری سڕاوە' };
const KARRADA_NAME: Record<LanguageCode, string> = { en: 'Karrada', ar: 'الكرادة', ckb: 'کەڕادە' };
const MANSOUR_NAME: Record<LanguageCode, string> = { en: 'Mansour', ar: 'المنصور', ckb: 'مەنسوور' };

// --- helpers ----------------------------------------------------------------------------------

/** Runs `fn` in a request of `viewerId` (null = signed out) reading in `lang`; events are stored at commit. */
function asViewer<T>(viewerId: ID | null, fn: (ctx: RequestContext) => Promise<T>, lang: LanguageCode = 'en'): Promise<T> {
  return withContext(api, { viewerId, lang }, fn);
}

/** Like `asViewer`, counting the SQL statements `fn` sends. */
async function countQueries<T>(viewerId: ID, fn: (ctx: RequestContext) => Promise<T>): Promise<{ value: T; queries: number }> {
  let queries = 0;
  const result = await api.db.begin(async (tx) => {
    await tx`select set_config('search_path', 'app, extensions, public', true)`;
    const counted = new Proxy(tx, {
      apply(target, thisArg, args) {
        queries += 1;
        return Reflect.apply(target, thisArg, args);
      },
    });
    const ctx = new RequestContext(api.deps, counted, {
      method: 'test.count',
      nowMs: api.clock.now(),
      lang: 'en',
      ipHash: null,
      idempotencyKey: null,
      token: null,
    });
    ctx.viewerId = viewerId;
    return { value: await fn(ctx) };
  });
  return { value: (result as { value: T }).value, queries };
}

function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`missing ${what}`);
  return value;
}

const iso = (ms: number) => new Date(ms).toISOString();
const sorted = (list: readonly string[]) => [...list].sort();

/** Every point (`{ latitude, longitude }`) and string inside a response. */
function collect(value: unknown, out: { points: LatLng[]; strings: string[] } = { points: [], strings: [] }) {
  if (typeof value === 'string') out.strings.push(value);
  else if (Array.isArray(value)) for (const v of value) collect(v, out);
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.latitude === 'number' && typeof o.longitude === 'number') out.points.push({ latitude: o.latitude, longitude: o.longitude });
    for (const v of Object.values(o)) collect(v, out);
  }
  return out;
}

function containsPoint(value: unknown, p: LatLng): boolean {
  return collect(value).points.some((q) => Math.abs(q.latitude - p.latitude) < 1e-9 && Math.abs(q.longitude - p.longitude) < 1e-9);
}

function containsText(value: unknown, text: string): boolean {
  return collect(value).strings.some((s) => s.includes(text));
}

function describeRef(ref: EventRef): string {
  switch (ref.type) {
    case 'report.upserted':
    case 'report.removed':
      return `${ref.type}:${ref.reportId}`;
    case 'message.upserted':
      return `${ref.type}:${ref.messageId}`;
    case 'thread.upserted':
      return `${ref.type}:${ref.threadId}`;
    case 'typing':
      return `typing:${ref.threadId}:${ref.userId}`;
    case 'booking.upserted':
      return `${ref.type}:${ref.bookingId}`;
    case 'trip.upserted':
    case 'live.updated':
      return `${ref.type}:${ref.tripId}`;
    case 'me.updated':
      return ref.type;
  }
}

/** `type:subject` of the stored refs for `userId`, sorted. */
function refsOf(events: StoredEvent[], userId: ID): string[] {
  return sorted(events.filter((e) => e.userId === userId).map((e) => describeRef(e.ref)));
}

/** A driver (Ali, home near Karrada, work near Mansour) with a trip tomorrow, and two possible riders. */
async function rideWorld(opts: { seatsTotal?: number; status?: TripStatus } = {}) {
  const ali = await insertUser(api, { displayName: 'Ali Hassan', altNames: { ar: 'علي حسن', ckb: 'عەلی حەسەن' } });
  const car = await insertDriver(api, ali.id);
  const sara = await insertUser(api, {
    displayName: 'Sara Ahmed',
    altNames: { ar: 'سارة أحمد' },
    avatarUrl: SARA_AVATAR.stored,
  });
  const noor = await insertUser(api, { displayName: 'Noor Kareem' });
  const tripId = await insertTrip(api, ali.id, { seatsTotal: opts.seatsTotal ?? 3, status: opts.status ?? 'scheduled' });
  return { ali, car, sara, noor, tripId };
}

/** A trip group chat with these members, linked from the trip. */
async function insertGroup(tripId: ID, members: ID[]): Promise<ID> {
  const threadId = await insertThread(api, 'trip_group', members, { tripId });
  await api.db`update app.trips set group_thread_id = ${threadId}::uuid where id = ${tripId}::uuid`;
  return threadId;
}

async function groupOf(tripId: ID): Promise<ID | null> {
  const [row] = await api.db<{ group_thread_id: ID | null }[]>`select group_thread_id from app.trips where id = ${tripId}::uuid`;
  return row?.group_thread_id ?? null;
}

async function participantsOf(threadId: ID): Promise<ID[]> {
  const rows = await api.db<{ user_id: ID }[]>`select user_id from app.thread_participants where thread_id = ${threadId}::uuid`;
  return sorted(rows.map((r) => r.user_id));
}

interface StoredMessage {
  id: ID;
  sender_id: ID | null;
  system_key: string | null;
  system_params: Record<string, unknown> | null;
  system_user_params: Record<string, unknown> | null;
}

/** Messages of the thread in the order they were written. */
async function messagesIn(threadId: ID | null): Promise<StoredMessage[]> {
  const rows = await api.db<StoredMessage[]>`
    select id, sender_id, system_key, system_params, system_user_params
    from app.messages where thread_id = ${must(threadId, 'thread')}::uuid
    order by seq`;
  return [...rows];
}

async function lastMessageIn(threadId: ID | null): Promise<StoredMessage> {
  return must((await messagesIn(threadId)).at(-1), 'message');
}

interface BookingState {
  status: string;
  cancelled_by: string | null;
  cancel_reason: string | null;
  thread_id: ID | null;
  picked_up_at: string | null;
  confirmed_at: string | null;
  agreed_price: unknown;
}

async function bookingState(id: ID): Promise<BookingState> {
  const [row] = await api.db<BookingState[]>`
    select status, cancelled_by, cancel_reason, thread_id, picked_up_at, confirmed_at, agreed_price
    from app.bookings where id = ${id}::uuid`;
  return must(row, 'booking');
}

async function driverStats(userId: ID): Promise<{ completed_trips: number; reliability: number }> {
  const [row] = await api.db<{ completed_trips: number; reliability: number }[]>`
    select completed_trips, reliability from app.drivers where user_id = ${userId}::uuid`;
  return must(row, 'driver');
}

// --- people -----------------------------------------------------------------------------------

describe('people', () => {
  it('shows other people only the public profile, and the owner their phone and places', async () => {
    const home = { id: 'home', name: 'Home', location: offset(KARRADA, 0.0031, 0.0042), kind: 'home' as const };
    const sara = await insertUser(api, {
      displayName: 'Sara Ahmed',
      altNames: { ar: 'سارة أحمد', ckb: '' },
      avatarUrl: SARA_AVATAR.stored,
      languages: ['ar', 'en'],
      ratingSum: 9,
      ratingCount: 2,
      reputation: 12,
      homePlace: home,
    });
    const noor = await insertUser(api);

    const profiles = await asViewer(noor.id, (ctx) => buildProfiles(ctx, [sara.id, 'not-a-uuid', randomUUID()]));
    expect([...profiles.keys()]).toEqual([sara.id]);
    const profile = must(profiles.get(sara.id));
    expect(profile).toEqual({
      id: sara.id,
      displayName: 'Sara Ahmed',
      altNames: { ar: 'سارة أحمد' },
      avatarColor: expect.any(String),
      avatarUrl: SARA_AVATAR.url,
      rating: 4.5,
      ratingCount: 2,
      isDriver: false,
      driverVerified: false,
      memberSince: THURSDAY_NOON,
      languages: ['ar', 'en'],
      reputation: 12,
    });
    expect(containsText(profile, must(sara.phone))).toBe(false);
    expect(containsPoint(profile, home.location)).toBe(false);

    const me = must(await asViewer(sara.id, (ctx) => buildMe(ctx, sara.id)));
    expect(me).toEqual({
      ...profile,
      phone: sara.phone,
      homePlace: { id: 'home', name: 'Home', location: home.location, kind: 'home' },
      hasDriverProfile: false,
    });
  });

  it('marks drivers, and verified drivers only once their documents were checked', async () => {
    const ali = await insertUser(api);
    await insertDriver(api, ali.id);
    const omar = await insertUser(api);
    await insertDriver(api, omar.id, { verification: 'pending' });
    const profiles = await asViewer(null, (ctx) => buildProfiles(ctx, [ali.id, omar.id]));
    expect(profiles.get(ali.id)).toMatchObject({ isDriver: true, driverVerified: true });
    expect(profiles.get(omar.id)).toMatchObject({ isDriver: true, driverVerified: false });
    expect(await asViewer(omar.id, (ctx) => buildMe(ctx, omar.id))).toMatchObject({ hasDriverProfile: true });
  });

  it.each(LANGS)('names a deleted account in the reader language, without its name, photo, rating or badge (%s)', async (lang) => {
    const gone = await insertUser(api, {
      displayName: 'Old Name',
      altNames: { ar: 'اسم قديم' },
      avatarUrl: 'https://img.test/gone.jpg',
      ratingSum: 10,
      ratingCount: 2,
      reputation: 40,
      languages: ['ar'],
      phone: null,
      deleted: true,
    });
    await insertDriver(api, gone.id);
    const profile = must((await asViewer(null, (ctx) => buildProfiles(ctx, [gone.id]), lang)).get(gone.id));
    expect(profile).toEqual({
      id: gone.id,
      displayName: DELETED[lang],
      avatarColor: expect.any(String),
      rating: null,
      ratingCount: 0,
      isDriver: false,
      driverVerified: false,
      memberSince: THURSDAY_NOON,
      languages: [],
      reputation: 0,
    });
    expect(await asViewer(gone.id, (ctx) => buildMe(ctx, gone.id))).toBeNull();
  });

  it('names people in the reader script when they gave a spelling for it', async () => {
    const row = { display_name: 'Ali Hassan', alt_names: { ar: 'علي حسن', ckb: 'عەلی حەسەن' }, deleted_at: null };
    await asViewer(
      null,
      async (ctx) => {
        expect(nameOf(ctx, row)).toBe('علي حسن');
        expect(nameOf(ctx, row, 'en')).toBe('Ali Hassan');
        expect(shortNameOf(ctx, row, 'ckb')).toBe('عەلی');
        expect(nameOf(ctx, { ...row, alt_names: { ar: '  ' } })).toBe('Ali Hassan');
        expect(shortNameOf(ctx, { ...row, deleted_at: THURSDAY_NOON })).toBe(DELETED.ar);
      },
      'ar',
    );
  });
});

// --- drivers ----------------------------------------------------------------------------------

describe('drivers', () => {
  it.each(LANGS)('shows riders the masked plate and bases as a named 500 m area, never the exact points (%s)', async (lang) => {
    const ali = await insertUser(api, { displayName: 'Ali Hassan' });
    const car = await insertDriver(api, ali.id, { color: 'white', preferenceNote: 'Quiet ride' });
    const noor = await insertUser(api);
    const drivers = await asViewer(noor.id, (ctx) => buildDrivers(ctx, [ali.id, noor.id]), lang);
    expect([...drivers.keys()]).toEqual([ali.id]);
    const driver = must(drivers.get(ali.id));
    expect(driver.vehicle).toEqual({
      make: 'Toyota',
      model: 'Corolla',
      color: 'white',
      colorHex: carColors.white,
      year: 2019,
      plateMasked: maskPlate(car.plate),
      seats: 4,
      hasAirConditioning: true,
    });
    expect(driver.bases).toEqual([
      { kind: 'home', areaName: KARRADA_NAME[lang], approxCenter: snapToGrid(HOME_EXACT, 500), approxRadiusM: 600 },
      { kind: 'work', areaName: MANSOUR_NAME[lang], approxCenter: snapToGrid(WORK_EXACT, 500), approxRadiusM: 600 },
    ]);
    expect(driver).toMatchObject({
      userId: ali.id,
      verification: 'verified',
      bio: 'Calm driver',
      completedTrips: 0,
      reliability: 1,
      responseMinutes: 5,
      preferences: { smokingAllowed: false, luggageOk: true, note: 'Quiet ride' },
    });
    expect(containsText(driver, car.plate)).toBe(false);
    expect(containsText(driver, must(ali.phone))).toBe(false);
    expect(containsPoint(driver, HOME_EXACT) || containsPoint(driver, WORK_EXACT)).toBe(false);
  });

  it("uses the driver's own name for a base in every language", async () => {
    const ali = await insertUser(api);
    await insertDriver(api, ali.id, { bases: [{ kind: 'home', exact: HOME_EXACT, areaName: 'Karrada Dakhil' }] });
    for (const lang of LANGS) {
      const driver = must((await asViewer(null, (ctx) => buildDrivers(ctx, [ali.id]), lang)).get(ali.id));
      expect(driver.bases).toEqual([
        { kind: 'home', areaName: 'Karrada Dakhil', approxCenter: snapToGrid(HOME_EXACT, 500), approxRadiusM: 600 },
      ]);
    }
  });

  it('gives the driver their exact bases and full plate; the plate elsewhere only where allowed', async () => {
    const ali = await insertUser(api);
    const car = await insertDriver(api, ali.id);
    const mine = must(await asViewer(ali.id, (ctx) => buildMyDriverProfile(ctx, ali.id)));
    expect(mine.plate).toBe(car.plate);
    expect(mine.profile.vehicle.plate).toBe(car.plate);
    expect(mine.privateBases).toEqual([
      { kind: 'home', areaName: 'Karrada', approxCenter: snapToGrid(HOME_EXACT, 500), approxRadiusM: 600, exact: HOME_EXACT },
      { kind: 'work', areaName: 'Mansour', approxCenter: snapToGrid(WORK_EXACT, 500), approxRadiusM: 600, exact: WORK_EXACT },
    ]);
    expect(await asViewer(null, (ctx) => buildMyDriverProfile(ctx, randomUUID()))).toBeNull();

    const shown = await asViewer(null, (ctx) => buildDrivers(ctx, [ali.id], { showPlate: (id) => id === ali.id }));
    expect(shown.get(ali.id)?.vehicle.plate).toBe(car.plate);
  });

  it("keeps a deleted driver's car but not their bases, bio or note", async () => {
    const gone = await insertUser(api, { displayName: 'Old Name', deleted: true });
    await insertDriver(api, gone.id, { bio: 'Hello', preferenceNote: 'No smoking please' });
    const driver = must((await asViewer(null, (ctx) => buildDrivers(ctx, [gone.id]))).get(gone.id));
    expect(driver.bases).toEqual([]);
    expect(driver.bio).toBeUndefined();
    expect(driver.preferences.note).toBeUndefined();
    expect(driver.vehicle.plate).toBeUndefined();
    expect(driver.profile.displayName).toBe(DELETED.en);
    expect(containsText(driver, 'Old Name')).toBe(false);
  });
});

// --- trips ------------------------------------------------------------------------------------

describe('trips', () => {
  it.each(LANGS)('shows a typed start only as its area and 500 m cell, never the label or exact point (%s)', async (lang) => {
    const { ali, noor, tripId } = await rideWorld();
    for (const viewer of [noor.id, ali.id, null]) {
      const trip = must((await asViewer(viewer, (ctx) => buildTrips(ctx, viewer, [tripId]), lang)).get(tripId));
      expect(trip.from).toEqual({ label: KARRADA_NAME[lang], location: snapToGrid(TRIP_FROM_EXACT, 500) });
      expect(trip.to).toEqual({ label: 'Al-Mansour Mall', location: TRIP_TO_EXACT });
      expect(containsText(trip, TRIP_FROM_LABEL)).toBe(false);
      expect(containsPoint(trip, TRIP_FROM_EXACT)).toBe(false);
    }
  });

  it.each(LANGS)("names a trip from home to work by the driver's areas, at the 500 m cells (%s)", async (lang) => {
    const ali = await insertUser(api);
    await insertDriver(api, ali.id);
    const tripId = await insertTrip(api, ali.id, { from: { baseKind: 'home' }, to: { baseKind: 'work' } });
    const trip = must((await asViewer(null, (ctx) => buildTrips(ctx, null, [tripId]), lang)).get(tripId));
    expect(trip.from).toEqual({ label: KARRADA_NAME[lang], location: snapToGrid(HOME_EXACT, 500), baseKind: 'home' });
    expect(trip.to).toEqual({ label: MANSOUR_NAME[lang], location: snapToGrid(WORK_EXACT, 500), baseKind: 'work' });
    expect(containsPoint(trip, HOME_EXACT) || containsPoint(trip, WORK_EXACT)).toBe(false);
  });

  it("uses the driver's own area name for a base endpoint", async () => {
    const ali = await insertUser(api);
    await insertDriver(api, ali.id, { bases: [{ kind: 'home', exact: HOME_EXACT, areaName: 'Karrada Dakhil' }] });
    const tripId = await insertTrip(api, ali.id, { from: { baseKind: 'home' } });
    for (const lang of LANGS) {
      const trip = must((await asViewer(null, (ctx) => buildTrips(ctx, null, [tripId]), lang)).get(tripId));
      expect(trip.from).toEqual({ label: 'Karrada Dakhil', location: snapToGrid(HOME_EXACT, 500), baseKind: 'home' });
    }
  });

  it('shows full rider profiles and the group chat only to the driver and riders holding a seat', async () => {
    const { ali, sara, noor, tripId } = await rideWorld({ seatsTotal: 4 });
    const saraBooking = await insertBooking(api, tripId, sara.id, { status: 'confirmed', seats: 2 });
    await insertBooking(api, tripId, noor.id); // a request holds no seat
    const groupId = await insertGroup(tripId, [ali.id, sara.id]);
    const view = async (viewer: ID | null) =>
      must((await asViewer(viewer, (ctx) => buildTrips(ctx, viewer, [tripId]))).get(tripId));

    for (const viewer of [ali.id, sara.id]) {
      const trip = await view(viewer);
      expect(trip).toMatchObject({ seatsTotal: 4, seatsBooked: 2, groupThreadId: groupId, status: 'scheduled' });
      expect(trip.riders).toEqual([
        expect.objectContaining({
          id: sara.id,
          displayName: 'Sara Ahmed',
          altNames: { ar: 'سارة أحمد' },
          avatarUrl: SARA_AVATAR.url,
        }),
      ]);
    }
    for (const viewer of [noor.id, null]) {
      const trip = await view(viewer);
      expect(trip.seatsBooked).toBe(2);
      expect(trip.groupThreadId).toBeUndefined();
      // Only a first name and a colour, under an id that is not the user's (nobody can look the rider up with it).
      expect(trip.riders).toEqual([
        {
          id: `rider:${saraBooking}`,
          displayName: 'Sara',
          avatarColor: expect.any(String),
          rating: null,
          ratingCount: 0,
          isDriver: false,
          driverVerified: false,
          memberSince: THURSDAY_NOON,
          languages: [],
          reputation: 0,
        },
      ]);
      expect(containsText(trip, sara.id)).toBe(false);
      expect(containsText(trip, 'Ahmed') || containsText(trip, 'أحمد')).toBe(false);
      expect(containsText(trip, SARA_AVATAR_ID)).toBe(false);
    }
    // The first name comes in the reader's own script, with no spelling list.
    const arabic = must((await asViewer(null, (ctx) => buildTrips(ctx, null, [tripId]), 'ar')).get(tripId));
    expect(arabic.riders).toEqual([expect.objectContaining({ id: `rider:${saraBooking}`, displayName: 'سارة' })]);
    expect(arabic.riders?.[0]).not.toHaveProperty('altNames');
  });

  it('counts the seats of completed and no-show bookings, and lists a deleted rider as "Deleted user"', async () => {
    const { ali, sara, noor, tripId } = await rideWorld({ status: 'completed', seatsTotal: 4 });
    const gone = await insertUser(api, { displayName: 'Old Name', deleted: true });
    await insertBooking(api, tripId, sara.id, { status: 'completed', pickedUpAt: THURSDAY_NOON });
    await insertBooking(api, tripId, noor.id, { status: 'no_show' });
    const goneBooking = await insertBooking(api, tripId, gone.id, { status: 'completed', seats: 2, pickedUpAt: THURSDAY_NOON });
    const trip = must((await asViewer(ali.id, (ctx) => buildTrips(ctx, ali.id, [tripId]), 'ckb')).get(tripId));
    expect(trip.seatsBooked).toBe(4);
    expect(sorted((trip.riders ?? []).map((r) => r.displayName))).toEqual(sorted(['Sara Ahmed', DELETED.ckb]));
    expect(containsText(trip, 'Old Name')).toBe(false);
    // A stranger gets the opaque id for a deleted rider too, never the user id.
    const stranger = must((await asViewer(null, (ctx) => buildTrips(ctx, null, [tripId]), 'ckb')).get(tripId));
    expect(stranger.riders?.find((r) => r.displayName === DELETED.ckb)?.id).toBe(`rider:${goneBooking}`);
    expect(containsText(stranger, gone.id)).toBe(false);
  });
});

// --- bookings ---------------------------------------------------------------------------------

describe('bookings', () => {
  it.each(LANGS)('shows the driver a requested pickup and drop-off only as areas; the rider sees them exactly (%s)', async (lang) => {
    const { ali, sara, tripId } = await rideWorld();
    const dropoff = { label: 'Gate 3, Al-Mansour Mall', location: offset(MANSOUR, 0.00172, 0.00041) };
    const bookingId = await insertBooking(api, tripId, sara.id, { dropoff, note: 'Two bags' });

    const forDriver = must((await asViewer(ali.id, (ctx) => buildBookings(ctx, ali.id, [bookingId]), lang)).get(bookingId));
    expect(forDriver.pickup).toEqual({ label: KARRADA_NAME[lang], location: snapToGrid(PICKUP_EXACT, 500) });
    expect(forDriver.dropoff).toEqual({ label: MANSOUR_NAME[lang], location: snapToGrid(dropoff.location, 500) });
    expect(containsText(forDriver, PICKUP_LABEL) || containsText(forDriver, dropoff.label)).toBe(false);
    expect(containsPoint(forDriver, PICKUP_EXACT) || containsPoint(forDriver, dropoff.location)).toBe(false);

    const forRider = must((await asViewer(sara.id, (ctx) => buildBookings(ctx, sara.id, [bookingId]), lang)).get(bookingId));
    expect(forRider).toMatchObject({
      tripId,
      driverId: ali.id,
      riderId: sara.id,
      seats: 1,
      pickup: { label: PICKUP_LABEL, location: PICKUP_EXACT },
      dropoff,
      note: 'Two bags',
      status: 'requested',
    });
  });

  it('shows the driver the exact pickup once the booking holds a seat, and only then', async () => {
    const { ali, tripId } = await rideWorld({ seatsTotal: 6 });
    const cases = [
      ['requested', false],
      ['confirmed', true],
      ['completed', true],
      ['no_show', true],
      ['declined', false],
      ['cancelled', false],
    ] as const;
    for (const [status, exact] of cases) {
      const rider = await insertUser(api);
      const bookingId = await insertBooking(api, tripId, rider.id, { status });
      const booking = must((await asViewer(ali.id, (ctx) => buildBookings(ctx, ali.id, [bookingId]))).get(bookingId));
      expect([status, containsPoint(booking, PICKUP_EXACT), containsText(booking, PICKUP_LABEL)]).toEqual([status, exact, exact]);
    }
  });

  it('shows the full plate to the driver, and to the rider only while the booking is confirmed', async () => {
    const { ali, car, tripId } = await rideWorld({ seatsTotal: 6 });
    const cases = [
      ['requested', false],
      ['confirmed', true],
      ['completed', false],
      ['cancelled', false],
    ] as const;
    for (const [status, riderSeesPlate] of cases) {
      const rider = await insertUser(api);
      const bookingId = await insertBooking(api, tripId, rider.id, { status });
      const forRider = must((await asViewer(rider.id, (ctx) => buildBookingContexts(ctx, rider.id, [bookingId]))).get(bookingId));
      const forDriver = must((await asViewer(ali.id, (ctx) => buildBookingContexts(ctx, ali.id, [bookingId]))).get(bookingId));
      expect([status, forRider.driver.vehicle.plate]).toEqual([status, riderSeesPlate ? car.plate : undefined]);
      expect([status, containsText(forRider, car.plate)]).toEqual([status, riderSeesPlate]);
      expect(forRider.driver.vehicle.plateMasked).toBe(maskPlate(car.plate));
      expect(forDriver.driver.vehicle.plate).toBe(car.plate);
      for (const view of [forRider, forDriver]) {
        expect(containsText(view, must(ali.phone)) || containsText(view, must(rider.phone))).toBe(false);
        expect(containsPoint(view, HOME_EXACT) || containsPoint(view, WORK_EXACT)).toBe(false);
      }
    }
  });

  it('gives a booking its trip as the rider sees it, with the agreed price', async () => {
    const { ali, sara, noor, tripId } = await rideWorld();
    const groupId = await insertGroup(tripId, [ali.id, sara.id]);
    const agreedPrice = { amount: 5000, currency: 'IQD' as const, per: 'seat' as const, agreedAt: THURSDAY_NOON };
    const confirmed = await insertBooking(api, tripId, sara.id, { status: 'confirmed', agreedPrice });
    const requested = await insertBooking(api, tripId, noor.id);

    const forSara = must((await asViewer(sara.id, (ctx) => buildBookingContexts(ctx, sara.id, [confirmed]))).get(confirmed));
    expect(forSara.booking.agreedPrice).toEqual(agreedPrice);
    expect(forSara.trip).toMatchObject({ id: tripId, groupThreadId: groupId, seatsBooked: 1 });
    expect(forSara.rider).toMatchObject({ id: sara.id, displayName: 'Sara Ahmed' });
    expect(forSara.driver.userId).toBe(ali.id);

    const forNoor = must((await asViewer(noor.id, (ctx) => buildBookingContexts(ctx, noor.id, [requested]))).get(requested));
    expect(forNoor.trip.groupThreadId).toBeUndefined();
    expect(forNoor.trip.riders).toEqual([expect.objectContaining({ id: `rider:${confirmed}`, displayName: 'Sara' })]);
  });

  it('loads any number of bookings with the same number of queries', async () => {
    const sara = await insertUser(api);
    const ids: ID[] = [];
    for (let i = 0; i < 4; i += 1) {
      const driver = await insertUser(api);
      await insertDriver(api, driver.id);
      const tripId = await insertTrip(api, driver.id);
      ids.push(await insertBooking(api, tripId, sara.id, { status: 'confirmed' }));
    }
    const one = await countQueries(sara.id, (ctx) => buildBookingContexts(ctx, sara.id, ids.slice(0, 1)));
    const four = await countQueries(sara.id, (ctx) => buildBookingContexts(ctx, sara.id, ids));
    expect(one.value.size).toBe(1);
    expect(four.value.size).toBe(4);
    expect(four.queries).toBe(one.queries);
    expect(one.queries).toBeGreaterThan(0);
  });
});

// --- reports ----------------------------------------------------------------------------------

describe('reports', () => {
  it('shows the reporter as an alias and a per-report handle; their own id only to themself', async () => {
    const reporter = await insertUser(api, {
      displayName: 'Noor Hassan',
      altNames: { ar: 'نور حسن' },
      reputation: 30,
      avatarColor: carColors.green,
    });
    const sara = await insertUser(api);
    const reportId = await insertReport(api, reporter.id, { note: 'Speed check' });
    await insertVote(api, reportId, sara.id, 'still_there');
    await insertThanks(api, reportId, sara.id);

    const forSara = must((await asViewer(sara.id, (ctx) => buildReports(ctx, sara.id, [reportId]))).get(reportId));
    expect(forSara.reporter).toEqual({ id: `reporter:${reportId}`, alias: 'Noor H.', reputation: 30, avatarColor: carColors.green });
    expect(forSara).toMatchObject({ id: reportId, type: 'police', note: 'Speed check', mine: false, myVote: 'still_there', iThanked: true });
    expect(containsText(forSara, reporter.id) || containsText(forSara, 'Hassan')).toBe(false);

    const inArabic = must((await asViewer(sara.id, (ctx) => buildReports(ctx, sara.id, [reportId]), 'ar')).get(reportId));
    expect(inArabic.reporter.alias).toBe('نور ح.');

    const forReporter = must((await asViewer(reporter.id, (ctx) => buildReports(ctx, reporter.id, [reportId]))).get(reportId));
    expect(forReporter.reporter.id).toBe(reporter.id);
    expect(forReporter).toMatchObject({ mine: true, iThanked: false });
    expect(forReporter.myVote).toBeUndefined();

    const signedOut = must((await asViewer(null, (ctx) => buildReports(ctx, null, [reportId]))).get(reportId));
    expect(signedOut).toMatchObject({ mine: false, iThanked: false, reporter: { id: `reporter:${reportId}` } });
    expect(signedOut.myVote).toBeUndefined();
  });

  it.each(LANGS)('names a deleted reporter in the reader language, with no reputation (%s)', async (lang) => {
    const gone = await insertUser(api, { displayName: 'Old Name', reputation: 50, deleted: true });
    const reportId = await insertReport(api, gone.id);
    const view = must((await asViewer(null, (ctx) => buildReports(ctx, null, [reportId]), lang)).get(reportId));
    expect(view.reporter).toMatchObject({ id: `reporter:${reportId}`, alias: DELETED[lang], reputation: 0 });
    expect(containsText(view, 'Old')).toBe(false);
  });

  it("names the report's road in the reader language, else keeps the stored name", async () => {
    const reporter = await insertUser(api);
    const onNidal = await insertReport(api, reporter.id, {
      location: { latitude: 33.32635, longitude: 44.42022 },
      roadName: 'Typed road',
    });
    const elsewhere = await insertReport(api, reporter.id, { roadName: 'Stored road' });
    const names: Record<LanguageCode, string> = { en: 'Al-Nidal St', ar: 'شارع النضال', ckb: 'شەقامی نیزال' };
    for (const lang of LANGS) {
      const views = await asViewer(null, (ctx) => buildReports(ctx, null, [onNidal, elsewhere]), lang);
      expect(views.get(onNidal)?.roadName).toBe(names[lang]);
      expect(views.get(elsewhere)?.roadName).toBe('Stored road');
    }
  });

  it('leaves out removed, expired and disabled reports, and reporters blocked either way', async () => {
    const viewer = await insertUser(api);
    const reporter = await insertUser(api);
    const blocksViewer = await insertUser(api);
    const blockedByViewer = await insertUser(api);
    await insertBlock(api, blocksViewer.id, viewer.id);
    await insertBlock(api, viewer.id, blockedByViewer.id);
    const live = await insertReport(api, reporter.id);
    const own = await insertReport(api, viewer.id);
    const hidden = [
      await insertReport(api, reporter.id, { removedAt: THURSDAY_NOON, removedReason: 'reporter' }),
      await insertReport(api, reporter.id, { createdAt: iso(api.clock.now() - 3_600_000), expiresAt: THURSDAY_NOON }),
      await insertReport(api, reporter.id, { type: 'closure' }),
      await insertReport(api, blocksViewer.id),
      await insertReport(api, blockedByViewer.id),
    ];
    const all = ['traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure'];
    await api.db`
      update app.app_config set value = ${api.db.json(all.filter((t) => t !== 'closure'))}::jsonb
      where key = 'enabled_report_types'`;
    try {
      const visible = await asViewer(viewer.id, (ctx) => buildVisibleReports(ctx, viewer.id, [live, own, ...hidden]));
      expect(sorted([...visible.keys()])).toEqual(sorted([live, own]));
      const refs = [live, ...hidden].map((reportId): EventRef => ({ type: 'report.upserted', reportId }));
      const events = await asViewer(viewer.id, (ctx) => buildEvents(ctx, viewer.id, refs));
      expect(events.map((e) => e?.type ?? null)).toEqual(['report.upserted', null, null, null, null, null]);
    } finally {
      await api.db`update app.app_config set value = ${api.db.json(all)}::jsonb where key = 'enabled_report_types'`;
    }
  });

  it('resolves a reporter handle to the reporter, and refuses removed or malformed refs', async () => {
    const reporter = await insertUser(api);
    const reportId = await insertReport(api, reporter.id);
    const removedId = await insertReport(api, reporter.id, { removedAt: THURSDAY_NOON, removedReason: 'moderator' });
    expect(await asViewer(null, (ctx) => resolveUserRef(ctx, `reporter:${reportId}`))).toBe(reporter.id);
    expect(await asViewer(null, (ctx) => resolveUserRef(ctx, reporter.id.toUpperCase()))).toBe(reporter.id);
    for (const ref of [`reporter:${removedId}`, `reporter:${randomUUID()}`, 'reporter:nope', 'nope', 42]) {
      await expectServiceError(
        asViewer(null, (ctx) => resolveUserRef(ctx, ref)),
        'not_found',
      );
    }
  });
});

// --- chat -------------------------------------------------------------------------------------

describe('chat', () => {
  it('gives each viewer their own message status', async () => {
    const sara = await insertUser(api);
    const ali = await insertUser(api);
    const t0 = api.clock.now();
    const threadId = await insertThread(api, 'direct', [sara.id, ali.id]);
    const fromAli = await insertMessage(api, threadId, ali.id, { createdAt: iso(t0 - 180_000) });
    const fromSara = await insertMessage(api, threadId, sara.id, { createdAt: iso(t0 - 120_000) });
    const system = await insertMessage(api, threadId, null, { systemKey: 'system.tripStarted', createdAt: iso(t0 - 60_000) });
    await setLastRead(api, threadId, sara.id, iso(t0 - 150_000));
    const statuses = async (viewer: ID) => {
      const views = await asViewer(viewer, (ctx) => buildMessages(ctx, viewer, [fromAli, fromSara, system]));
      return [fromAli, fromSara, system].map((id) => views.get(id)?.status);
    };
    expect(await statuses(sara.id)).toEqual(['read', 'sent', 'delivered']);
    expect(await statuses(ali.id)).toEqual(['read', 'delivered', 'delivered']);
    await setLastRead(api, threadId, ali.id, iso(t0));
    expect(await statuses(sara.id)).toEqual(['read', 'read', 'delivered']);
    expect(await statuses(ali.id)).toEqual(['read', 'read', 'delivered']);
  });

  it.each(LANGS)('names people in system messages in the reader script, a deleted one as "Deleted user" (%s)', async (lang) => {
    const ali = await insertUser(api, { displayName: 'Ali Hassan', altNames: { ar: 'علي حسن', ckb: 'عەلی حەسەن' } });
    const gone = await insertUser(api, { displayName: 'Old Name', deleted: true });
    const sara = await insertUser(api);
    const threadId = await insertThread(api, 'trip_group', [ali.id, sara.id]);
    const confirmed = await insertMessage(api, threadId, null, { systemKey: 'system.bookingConfirmed', systemUserParams: { name: ali.id } });
    const left = await insertMessage(api, threadId, null, { systemKey: 'system.riderLeft', systemUserParams: { name: gone.id } });
    const cancelled = await insertMessage(api, threadId, null, { systemKey: 'system.tripCancelled', systemParams: { reason: 'Flat tyre' } });
    const views = await asViewer(sara.id, (ctx) => buildMessages(ctx, sara.id, [confirmed, left, cancelled]), lang);
    const aliName: Record<LanguageCode, string> = { en: 'Ali', ar: 'علي', ckb: 'عەلی' };
    expect(views.get(confirmed)).toMatchObject({
      senderId: 'system',
      kind: 'system',
      systemKey: 'system.bookingConfirmed',
      systemParams: { name: aliName[lang] },
      status: 'delivered',
    });
    expect(views.get(left)?.systemParams).toEqual({ name: DELETED[lang] });
    expect(views.get(cancelled)?.systemParams).toEqual({ reason: 'Flat tyre' });
    expect(containsText([...views.values()], 'Old Name') || containsText([...views.values()], ali.id)).toBe(false);
  });

  it('shows price offers and shared places as sent', async () => {
    const { ali, sara, tripId } = await rideWorld();
    const bookingId = await insertBooking(api, tripId, sara.id);
    const threadId = await insertThread(api, 'direct', [sara.id, ali.id], { tripId, bookingId });
    const offerId = await insertMessage(api, threadId, ali.id, { priceOffer: { amount: 6000, currency: 'IQD', per: 'seat', bookingId } });
    const placeId = await insertMessage(api, threadId, sara.id, { location: { label: 'My door', location: PICKUP_EXACT } });
    const views = await asViewer(ali.id, (ctx) => buildMessages(ctx, ali.id, [offerId, placeId]));
    expect(views.get(offerId)).toMatchObject({
      kind: 'price_offer',
      senderId: ali.id,
      priceOffer: { amount: 6000, currency: 'IQD', per: 'seat', status: 'pending', bookingId },
    });
    expect(views.get(placeId)).toMatchObject({ kind: 'location', senderId: sara.id, location: { label: 'My door', location: PICKUP_EXACT } });
  });

  it("builds threads with the viewer's unread count, last message and block flag", async () => {
    const sara = await insertUser(api);
    const ali = await insertUser(api);
    const noor = await insertUser(api);
    const t0 = api.clock.now();
    const direct = await insertThread(api, 'direct', [sara.id, ali.id]);
    await insertMessage(api, direct, ali.id, { createdAt: iso(t0 - 180_000) });
    await insertMessage(api, direct, sara.id, { createdAt: iso(t0 - 120_000) });
    const system = await insertMessage(api, direct, null, { systemKey: 'system.priceAgreed', createdAt: iso(t0 - 60_000) });
    await setLastRead(api, direct, sara.id, iso(t0 - 150_000));
    await insertBlock(api, sara.id, ali.id);
    const group = await insertThread(api, 'trip_group', [ali.id, sara.id, noor.id]);
    await insertMessage(api, group, noor.id, { createdAt: iso(t0 - 30_000) });

    const forSara = await asViewer(sara.id, (ctx) => buildThreads(ctx, sara.id, [direct, group]));
    const saraDirect = must(forSara.get(direct));
    expect(saraDirect).toMatchObject({
      id: direct,
      kind: 'direct',
      unreadCount: 1,
      blockedByMe: true,
      updatedAt: THURSDAY_NOON,
      lastMessage: { id: system, senderId: 'system', status: 'delivered' },
    });
    expect(sorted(saraDirect.participants.map((p) => p.id))).toEqual(sorted([sara.id, ali.id]));
    expect(saraDirect.title).toBeUndefined();
    expect(containsText(saraDirect, must(ali.phone)) || containsText(saraDirect, must(sara.phone))).toBe(false);
    const saraGroup = must(forSara.get(group));
    expect(saraGroup.unreadCount).toBe(1);
    expect('blockedByMe' in saraGroup).toBe(false);
    expect(saraGroup.participants).toHaveLength(3);

    const aliDirect = must((await asViewer(ali.id, (ctx) => buildThreads(ctx, ali.id, [direct]))).get(direct));
    expect(aliDirect).toMatchObject({ unreadCount: 2, blockedByMe: false });
  });

  it('finds the newest message of each of several chats, ties by insertion order, and none for an empty chat', async () => {
    const sara = await insertUser(api);
    const ali = await insertUser(api);
    const t0 = api.clock.now();
    const threads: ID[] = [];
    for (let i = 0; i < 5; i += 1) threads.push(await insertThread(api, 'direct', [sara.id, (await insertUser(api)).id]));
    const empty = await insertThread(api, 'direct', [sara.id, ali.id]);
    // 0: newest in the middle of the insertion order; 1: three at the same instant (the last inserted wins);
    // 2: a single one; 3: many, newest first inserted; 4: a system message is a message too.
    await insertMessage(api, threads[0], sara.id, { createdAt: iso(t0 - 300_000) });
    const newest0 = await insertMessage(api, threads[0], sara.id, { createdAt: iso(t0 - 100_000) });
    await insertMessage(api, threads[0], sara.id, { createdAt: iso(t0 - 200_000) });
    await insertMessage(api, threads[1], sara.id, { createdAt: iso(t0 - 50_000) });
    await insertMessage(api, threads[1], sara.id, { createdAt: iso(t0 - 50_000) });
    const newest1 = await insertMessage(api, threads[1], sara.id, { createdAt: iso(t0 - 50_000) });
    const newest2 = await insertMessage(api, threads[2], sara.id, { createdAt: iso(t0 - 10_000) });
    const newest3 = await insertMessage(api, threads[3], sara.id, { createdAt: iso(t0 - 5_000) });
    for (let i = 1; i <= 20; i += 1) await insertMessage(api, threads[3], sara.id, { createdAt: iso(t0 - 5_000 - i * 1_000) });
    await insertMessage(api, threads[4], sara.id, { createdAt: iso(t0 - 90_000) });
    const newest4 = await insertMessage(api, threads[4], null, { systemKey: 'system.tripStarted', createdAt: iso(t0 - 80_000) });

    const last = await asViewer(sara.id, (ctx) => loadLastMessages(ctx, [...threads, empty, threads[0], null, undefined]));
    expect([...last.keys()].sort()).toEqual([...threads].sort());
    expect(threads.map((t) => last.get(t)?.id)).toEqual([newest0, newest1, newest2, newest3, newest4]);
    expect(last.has(empty)).toBe(false);
    expect((await asViewer(sara.id, (ctx) => loadLastMessages(ctx, []))).size).toBe(0);
  });
});

// --- live trips -------------------------------------------------------------------------------

describe('live trips', () => {
  async function liveWorld() {
    const world = await rideWorld({ status: 'in_progress' });
    const bookingId = await insertBooking(api, world.tripId, world.sara.id, { status: 'confirmed' });
    const requestId = await insertBooking(api, world.tripId, world.noor.id);
    return { ...world, bookingId, requestId };
  }

  it("stores the driver's position only during a started trip, and tells the people on it", async () => {
    const { ali, sara, tripId } = await liveWorld();
    const idle = await insertUser(api);
    await insertDriver(api, idle.id);
    await insertTrip(api, idle.id);
    expect(await asViewer(idle.id, (ctx) => recordDriverPosition(ctx, idle.id, KARRADA))).toEqual([]);
    expect(await takeEvents(api)).toEqual([]);

    const where = offset(KARRADA, 0.01, 0.01);
    expect(await asViewer(ali.id, (ctx) => recordDriverPosition(ctx, ali.id, where, -90))).toEqual([tripId]);
    const events = await takeEvents(api);
    expect(sorted(events.map((e) => e.userId))).toEqual(sorted([ali.id, sara.id]));
    expect(events.every((e) => describeRef(e.ref) === `live.updated:${tripId}`)).toBe(true);
    const [row] = await api.db`
      select driver_lat, driver_lng, driver_heading, updated_at from app.trip_live where trip_id = ${tripId}::uuid`;
    expect({ ...row }).toEqual({ driver_lat: where.latitude, driver_lng: where.longitude, driver_heading: 270, updated_at: THURSDAY_NOON });

    expect(await asViewer(ali.id, (ctx) => recordDriverPosition(ctx, ali.id, { latitude: Number.NaN, longitude: 44 }))).toEqual([]);
  });

  it('shows the position and ETA to the driver and riders holding a seat, nobody else', async () => {
    const { ali, sara, noor, tripId } = await liveWorld();
    const stranger = await insertUser(api);
    const where = offset(KARRADA, 0.01, 0.01);
    await asViewer(ali.id, (ctx) => recordDriverPosition(ctx, ali.id, where, 45));
    api.clock.advance(5_000);

    const forSara = await asViewer(sara.id, (ctx) => buildLiveTrip(ctx, sara.id, tripId));
    expect(forSara).toEqual({
      tripId,
      phase: 'driver_en_route',
      driverLocation: where,
      driverHeading: 45,
      etaToPickupS: etaSeconds(distanceM(where, PICKUP_EXACT)),
      updatedAt: THURSDAY_NOON,
    });
    expect(forSara?.etaToPickupS).toBeGreaterThan(0);
    expect(await asViewer(ali.id, (ctx) => buildLiveTrip(ctx, ali.id, tripId))).toEqual({
      tripId,
      phase: 'driver_en_route',
      driverLocation: where,
      driverHeading: 45,
      updatedAt: THURSDAY_NOON,
    });
    for (const viewer of [noor.id, stranger.id, null]) {
      expect(await asViewer(viewer, (ctx) => buildLiveTrip(ctx, viewer, tripId))).toBeNull();
    }
  });

  it('moves from arrived_at_pickup to on_board and completed, and shows nothing before the start', async () => {
    const { ali, sara, tripId, bookingId } = await liveWorld();
    await asViewer(ali.id, (ctx) => recordDriverPosition(ctx, ali.id, offset(PICKUP_EXACT, 0.0003, 0)));
    expect(await asViewer(sara.id, (ctx) => buildLiveTrip(ctx, sara.id, tripId))).toMatchObject({
      phase: 'arrived_at_pickup',
      etaToPickupS: 0,
    });

    await asViewer(ali.id, (ctx) => pickUpRecord(ctx, bookingId));
    const onBoard = must(await asViewer(sara.id, (ctx) => buildLiveTrip(ctx, sara.id, tripId)));
    expect(onBoard.phase).toBe('on_board');
    expect(onBoard.etaToPickupS).toBeUndefined();

    await asViewer(ali.id, (ctx) => completeTripRecord(ctx, tripId));
    api.clock.advance(1_000);
    for (const viewer of [sara.id, ali.id]) {
      expect(await asViewer(viewer, (ctx) => buildLiveTrip(ctx, viewer, tripId))).toEqual({
        tripId,
        phase: 'completed',
        updatedAt: api.clock.iso(),
      });
    }

    const later = await insertTrip(api, ali.id);
    await insertBooking(api, later, sara.id, { status: 'confirmed' });
    await api.db`
      insert into app.trip_live (trip_id, driver_lat, driver_lng, updated_at)
      values (${later}::uuid, ${KARRADA.latitude}::float8, ${KARRADA.longitude}::float8, ${THURSDAY_NOON}::timestamptz)`;
    expect(await asViewer(sara.id, (ctx) => buildLiveTrip(ctx, sara.id, later))).toEqual({
      tripId: later,
      phase: 'not_started',
      updatedAt: api.clock.iso(),
    });
  });
});

// --- realtime events --------------------------------------------------------------------------

describe('buildEvent', () => {
  async function eventWorld() {
    const world = await rideWorld();
    const omar = await insertUser(api);
    await insertBlock(api, world.ali.id, omar.id);
    const bookingId = await insertBooking(api, world.tripId, world.sara.id, { status: 'confirmed' });
    const threadId = await insertThread(api, 'direct', [world.sara.id, world.ali.id], { tripId: world.tripId, bookingId });
    const messageId = await insertMessage(api, threadId, world.ali.id, { text: 'See you at 7:30' });
    const reportId = await insertReport(api, world.ali.id);
    return { ...world, omar, bookingId, threadId, messageId, reportId };
  }

  it('builds each ref for its reader and drops what they may not see', async () => {
    const w = await eventWorld();
    const refs: EventRef[] = [
      { type: 'message.upserted', messageId: w.messageId },
      { type: 'thread.upserted', threadId: w.threadId },
      { type: 'typing', threadId: w.threadId, userId: w.ali.id, isTyping: true },
      { type: 'booking.upserted', bookingId: w.bookingId },
      { type: 'trip.upserted', tripId: w.tripId },
      { type: 'live.updated', tripId: w.tripId },
      { type: 'report.upserted', reportId: w.reportId },
      { type: 'report.removed', reportId: w.reportId },
      { type: 'me.updated' },
    ];
    const kinds = async (viewerId: ID) =>
      (await asViewer(viewerId, (ctx) => buildEvents(ctx, viewerId, refs))).map((e) => e?.type ?? null);
    const all = refs.map((r) => r.type);
    expect(await kinds(w.sara.id)).toEqual(all);
    // Nobody hears their own typing.
    expect(await kinds(w.ali.id)).toEqual(all.map((t) => (t === 'typing' ? null : t)));
    // A stranger sees the public trip and the report, nothing private.
    expect(await kinds(w.noor.id)).toEqual([null, null, null, null, 'trip.upserted', null, 'report.upserted', 'report.removed', 'me.updated']);
    // Someone the driver blocked sees neither the trip nor the driver's report.
    expect(await kinds(w.omar.id)).toEqual([null, null, null, null, null, null, null, 'report.removed', 'me.updated']);
  });

  it("builds the payload for its reader, with the reader's privacy and language", async () => {
    const w = await eventWorld();
    expect(await asViewer(w.ali.id, (ctx) => buildEvent(ctx, w.ali.id, { type: 'booking.upserted', bookingId: w.bookingId }))).toEqual({
      type: 'booking.upserted',
      booking: expect.objectContaining({ id: w.bookingId, pickup: { label: PICKUP_LABEL, location: PICKUP_EXACT } }),
    });
    const tripEvent = await asViewer(w.noor.id, (ctx) => buildEvent(ctx, w.noor.id, { type: 'trip.upserted', tripId: w.tripId }), 'ar');
    if (tripEvent?.type !== 'trip.upserted') throw new Error('expected a trip event');
    expect(tripEvent.trip.from.label).toBe(KARRADA_NAME.ar);
    expect(tripEvent.trip.riders).toEqual([expect.objectContaining({ id: `rider:${w.bookingId}`, displayName: 'سارة' })]);
    expect(tripEvent.trip.groupThreadId).toBeUndefined();
    expect(await asViewer(w.sara.id, (ctx) => buildEvent(ctx, w.sara.id, { type: 'message.upserted', messageId: w.messageId }))).toEqual({
      type: 'message.upserted',
      message: expect.objectContaining({ id: w.messageId, senderId: w.ali.id, text: 'See you at 7:30', status: 'delivered' }),
    });
    expect(await asViewer(w.sara.id, (ctx) => buildEvent(ctx, w.sara.id, { type: 'me.updated' }))).toEqual({
      type: 'me.updated',
      me: expect.objectContaining({ id: w.sara.id, phone: w.sara.phone }),
    });
  });

  it("drops typing between people blocked either way, refs to missing items and a deleted reader's account", async () => {
    const w = await eventWorld();
    await insertBlock(api, w.sara.id, w.ali.id);
    const typing = (userId: ID): EventRef => ({ type: 'typing', threadId: w.threadId, userId, isTyping: true });
    expect(await asViewer(w.sara.id, (ctx) => buildEvent(ctx, w.sara.id, typing(w.ali.id)))).toBeNull();
    expect(await asViewer(w.ali.id, (ctx) => buildEvent(ctx, w.ali.id, typing(w.sara.id)))).toBeNull();
    for (const messageId of ['nope', randomUUID()]) {
      expect(await asViewer(w.sara.id, (ctx) => buildEvent(ctx, w.sara.id, { type: 'message.upserted', messageId }))).toBeNull();
    }
    expect(await asViewer(w.sara.id, (ctx) => buildEvent(ctx, w.sara.id, { type: 'trip.upserted', tripId: randomUUID() }))).toBeNull();
    await api.db`update app.users set deleted_at = ${THURSDAY_NOON}::timestamptz where id = ${w.noor.id}::uuid`;
    expect(await asViewer(w.noor.id, (ctx) => buildEvent(ctx, w.noor.id, { type: 'me.updated' }))).toBeNull();
  });

  it('builds a batch of refs with a constant number of queries', async () => {
    const sara = await insertUser(api);
    const batches: EventRef[][] = [];
    for (let i = 0; i < 5; i += 1) {
      const driver = await insertUser(api);
      await insertDriver(api, driver.id);
      const tripId = await insertTrip(api, driver.id);
      const bookingId = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
      const threadId = await insertThread(api, 'direct', [sara.id, driver.id], { tripId, bookingId });
      const messageId = await insertMessage(api, threadId, driver.id);
      const reportId = await insertReport(api, driver.id);
      batches.push([
        { type: 'message.upserted', messageId },
        { type: 'thread.upserted', threadId },
        { type: 'typing', threadId, userId: driver.id, isTyping: true },
        { type: 'booking.upserted', bookingId },
        { type: 'trip.upserted', tripId },
        { type: 'live.updated', tripId },
        { type: 'report.upserted', reportId },
        { type: 'report.removed', reportId },
        { type: 'me.updated' },
      ]);
    }
    const one = await countQueries(sara.id, (ctx) => buildEvents(ctx, sara.id, batches[0]));
    const all = await countQueries(sara.id, (ctx) => buildEvents(ctx, sara.id, batches.flat()));
    expect(one.value.every(Boolean)).toBe(true);
    expect(all.value).toHaveLength(45);
    expect(all.value.every(Boolean)).toBe(true);
    expect(all.queries).toBe(one.queries);
    expect(one.queries).toBeGreaterThan(0);
  });
});

// --- operations: threads and messages ---------------------------------------------------------

describe('ops: threads and messages', () => {
  it('opens one direct thread per pair and records its context, without events', async () => {
    const { ali, sara, tripId } = await rideWorld();
    const first = await asViewer(sara.id, (ctx) => ensureDirectThread(ctx, sara.id, ali.id));
    expect(first).toMatchObject({ kind: 'direct', trip_id: null, booking_id: null });
    const second = await asViewer(ali.id, (ctx) => ensureDirectThread(ctx, ali.id, sara.id, { tripId }));
    expect(second).toMatchObject({ id: first.id, trip_id: tripId });
    const third = await asViewer(sara.id, (ctx) => ensureDirectThread(ctx, sara.id, ali.id));
    expect(third).toMatchObject({ id: first.id, trip_id: tripId });
    expect(await participantsOf(first.id)).toEqual(sorted([ali.id, sara.id]));
    expect(await takeEvents(api)).toEqual([]);
    await expectServiceError(
      asViewer(sara.id, (ctx) => ensureDirectThread(ctx, sara.id, sara.id)),
      'invalid_input',
    );
  });

  it('stores a message once per client id and tells both participants', async () => {
    const sara = await insertUser(api);
    const ali = await insertUser(api);
    const threadId = await insertThread(api, 'direct', [sara.id, ali.id]);
    const first = await asViewer(sara.id, (ctx) =>
      addMessage(ctx, { threadId, senderId: sara.id, kind: 'text', text: 'Salam', clientId: 'c-1' }),
    );
    expect(first.created).toBe(true);
    const expected = sorted([`message.upserted:${first.message.id}`, `thread.upserted:${threadId}`]);
    const events = await takeEvents(api);
    expect(refsOf(events, sara.id)).toEqual(expected);
    expect(refsOf(events, ali.id)).toEqual(expected);

    api.clock.advance(1_000);
    const again = await asViewer(sara.id, (ctx) =>
      addMessage(ctx, { threadId, senderId: sara.id, kind: 'text', text: 'Salam (retry)', clientId: 'c-1' }),
    );
    expect(again).toEqual({ message: first.message, created: false });
    expect(await takeEvents(api)).toEqual([]);

    const forSara = must((await asViewer(sara.id, (ctx) => buildThreads(ctx, sara.id, [threadId]))).get(threadId));
    const forAli = must((await asViewer(ali.id, (ctx) => buildThreads(ctx, ali.id, [threadId]))).get(threadId));
    expect([forSara.unreadCount, forAli.unreadCount]).toEqual([0, 1]);
    expect(forSara.lastMessage).toMatchObject({ id: first.message.id, text: 'Salam', status: 'sent', clientId: 'c-1' });
    expect(forAli.lastMessage?.status).toBe('delivered');
  });

  it('marks a thread read and tells the senders that their messages were read', async () => {
    const sara = await insertUser(api);
    const ali = await insertUser(api);
    const noor = await insertUser(api);
    const threadId = await insertThread(api, 'direct', [sara.id, ali.id]);
    const t0 = api.clock.now();
    const m1 = await insertMessage(api, threadId, ali.id, { createdAt: iso(t0 - 2_000) });
    const m2 = await insertMessage(api, threadId, ali.id, { createdAt: iso(t0 - 1_000) });
    await insertMessage(api, threadId, sara.id, { createdAt: iso(t0 - 500) });

    expect(await asViewer(sara.id, (ctx) => markThreadRead(ctx, threadId, sara.id))).toBe(true);
    let events = await takeEvents(api);
    expect(refsOf(events, sara.id)).toEqual([`thread.upserted:${threadId}`]);
    expect(refsOf(events, ali.id)).toEqual(sorted([`message.upserted:${m1}`, `message.upserted:${m2}`]));
    const forAli = await asViewer(ali.id, (ctx) => buildMessages(ctx, ali.id, [m1, m2]));
    expect([forAli.get(m1)?.status, forAli.get(m2)?.status]).toEqual(['read', 'read']);

    api.clock.advance(1_000);
    expect(await asViewer(sara.id, (ctx) => markThreadRead(ctx, threadId, sara.id))).toBe(true);
    events = await takeEvents(api);
    expect(events.map((e) => [e.userId, describeRef(e.ref)])).toEqual([[sara.id, `thread.upserted:${threadId}`]]);

    expect(await asViewer(noor.id, (ctx) => markThreadRead(ctx, threadId, noor.id))).toBe(false);
    expect(await takeEvents(api)).toEqual([]);
  });

  it('creates the trip group chat once, with the driver and the riders holding a seat', async () => {
    const { ali, sara, noor, tripId } = await rideWorld();
    await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    await insertBooking(api, tripId, noor.id);
    const group = must(await asViewer(ali.id, (ctx) => ensureGroupThread(ctx, tripId)));
    expect(group).toMatchObject({ kind: 'trip_group', trip_id: tripId, direct_key: null });
    expect(await participantsOf(group.id)).toEqual(sorted([ali.id, sara.id]));
    expect(await groupOf(tripId)).toBe(group.id);
    expect(must(await asViewer(ali.id, (ctx) => ensureGroupThread(ctx, tripId))).id).toBe(group.id);
    expect(await asViewer(ali.id, (ctx) => ensureGroupThread(ctx, randomUUID()))).toBeNull();
    expect(await asViewer(null, (ctx) => postSystem(ctx, null, 'system.tripStarted'))).toBeNull();
    expect(await asViewer(null, (ctx) => postSystem(ctx, randomUUID(), 'system.tripStarted'))).toBeNull();
    expect(await takeEvents(api)).toEqual([]);
  });
});

// --- operations: bookings and trips -----------------------------------------------------------

describe('ops: bookings and trips', () => {
  it('confirms a request: seat taken, chats opened, system messages and events for both', async () => {
    const { ali, sara, tripId } = await rideWorld();
    const bookingId = await insertBooking(api, tripId, sara.id);
    const row = await asViewer(ali.id, (ctx) => confirmBooking(ctx, bookingId));
    expect(row).toMatchObject({ id: bookingId, status: 'confirmed', confirmed_at: THURSDAY_NOON });
    const directId = must(row.thread_id);
    expect((await bookingState(bookingId)).thread_id).toBe(directId);
    const groupId = must(await groupOf(tripId));
    expect(await participantsOf(directId)).toEqual(sorted([ali.id, sara.id]));
    expect(await participantsOf(groupId)).toEqual(sorted([ali.id, sara.id]));

    const [confirmedMsg] = await messagesIn(directId);
    expect([confirmedMsg?.system_key, confirmedMsg?.system_user_params]).toEqual(['system.bookingConfirmed', { name: ali.id }]);
    const [joinedMsg] = await messagesIn(groupId);
    expect([joinedMsg?.system_key, joinedMsg?.system_user_params]).toEqual(['system.riderJoined', { name: sara.id }]);

    const expected = sorted([
      `booking.upserted:${bookingId}`,
      `trip.upserted:${tripId}`,
      `thread.upserted:${directId}`,
      `thread.upserted:${groupId}`,
      `message.upserted:${confirmedMsg.id}`,
      `message.upserted:${joinedMsg.id}`,
    ]);
    const events = await takeEvents(api);
    expect(refsOf(events, sara.id)).toEqual(expected);
    expect(refsOf(events, ali.id)).toEqual(expected);

    // Each reader sees the driver's first name in their own script.
    const inArabic = await asViewer(sara.id, (ctx) => buildMessages(ctx, sara.id, [confirmedMsg.id]), 'ar');
    expect(inArabic.get(confirmedMsg.id)?.systemParams).toEqual({ name: 'علي' });
    const trip = must((await asViewer(sara.id, (ctx) => buildTrips(ctx, sara.id, [tripId]))).get(tripId));
    expect(trip).toMatchObject({ seatsBooked: 1, groupThreadId: groupId });
    expect(trip.riders?.map((r) => r.id)).toEqual([sara.id]);

    await expectServiceError(
      asViewer(ali.id, (ctx) => confirmBooking(ctx, bookingId)),
      'conflict',
    );
  });

  it('refuses to confirm more seats than are free, or a request on a trip that is not open', async () => {
    const { ali, sara, noor, tripId } = await rideWorld({ seatsTotal: 2 });
    await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    const tooMany = await insertBooking(api, tripId, noor.id, { seats: 2 });
    const e = await expectServiceError(
      asViewer(ali.id, (ctx) => confirmBooking(ctx, tooMany)),
      'seats_unavailable',
    );
    expect(e.details).toEqual({ seatsLeft: 1 });
    expect((await bookingState(tooMany)).status).toBe('requested');

    const zainab = await insertUser(api);
    const started = await insertTrip(api, ali.id, { status: 'in_progress' });
    const late = await insertBooking(api, started, zainab.id);
    await expectServiceError(
      asViewer(ali.id, (ctx) => confirmBooking(ctx, late)),
      'conflict',
    );
    await expectServiceError(
      asViewer(ali.id, (ctx) => confirmBooking(ctx, randomUUID())),
      'not_found',
    );
    expect(await takeEvents(api)).toEqual([]);
  });

  it('never gives the last seat twice when two confirmations race', async () => {
    const { ali, sara, noor, tripId } = await rideWorld({ seatsTotal: 1 });
    const first = await insertBooking(api, tripId, sara.id);
    const second = await insertBooking(api, tripId, noor.id);
    const results = await Promise.allSettled([
      asViewer(ali.id, (ctx) => confirmBooking(ctx, first)),
      asViewer(ali.id, (ctx) => confirmBooking(ctx, second)),
    ]);
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.reason).toMatchObject({ code: 'seats_unavailable', details: { seatsLeft: 0 } });
    const [{ n }] = await api.db<{ n: number }[]>`
      select count(*)::int as n from app.bookings where trip_id = ${tripId}::uuid and status = 'confirmed'`;
    expect(n).toBe(1);
  });

  it("declines a request with the driver's reason and tells the rider", async () => {
    const { ali, sara, tripId } = await rideWorld();
    const bookingId = await insertBooking(api, tripId, sara.id);
    const row = await asViewer(ali.id, (ctx) => declineBooking(ctx, bookingId, 'The car is full'));
    expect(row).toMatchObject({ status: 'declined', cancel_reason: 'The car is full' });
    const declinedMsg = await lastMessageIn(row.thread_id);
    expect([declinedMsg.system_key, declinedMsg.system_user_params]).toEqual(['system.bookingDeclined', { name: ali.id }]);
    const expected = sorted([`booking.upserted:${bookingId}`, `message.upserted:${declinedMsg.id}`, `thread.upserted:${must(row.thread_id)}`]);
    const events = await takeEvents(api);
    expect(refsOf(events, sara.id)).toEqual(expected);
    expect(refsOf(events, ali.id)).toEqual(expected);
    await expectServiceError(
      asViewer(ali.id, (ctx) => declineBooking(ctx, bookingId)),
      'conflict',
    );
  });

  it('lets a rider cancel an accepted seat: the seat is freed and the rider leaves the group chat', async () => {
    const { ali, sara, tripId } = await rideWorld();
    const bookingId = await insertBooking(api, tripId, sara.id);
    const confirmed = await asViewer(ali.id, (ctx) => confirmBooking(ctx, bookingId));
    const directId = must(confirmed.thread_id);
    const groupId = must(await groupOf(tripId));
    await takeEvents(api);
    api.clock.advance(60_000);

    const row = await asViewer(sara.id, (ctx) => cancelBookingRecord(ctx, bookingId, 'rider', 'Plans changed'));
    expect(row).toMatchObject({ status: 'cancelled', cancelled_by: 'rider', cancel_reason: 'Plans changed', thread_id: directId });
    const cancelledMsg = await lastMessageIn(directId);
    expect([cancelledMsg.system_key, cancelledMsg.system_user_params]).toEqual(['system.bookingCancelled', { name: sara.id }]);
    const leftMsg = await lastMessageIn(groupId);
    expect([leftMsg.system_key, leftMsg.system_user_params]).toEqual(['system.riderLeft', { name: sara.id }]);
    expect(await participantsOf(groupId)).toEqual([ali.id]);
    const trip = must((await asViewer(ali.id, (ctx) => buildTrips(ctx, ali.id, [tripId]))).get(tripId));
    expect(trip).toMatchObject({ seatsBooked: 0, riders: [] });
    expect((await driverStats(ali.id)).reliability).toBe(1);

    const events = await takeEvents(api);
    expect(refsOf(events, ali.id)).toEqual(
      sorted([
        `booking.upserted:${bookingId}`,
        `trip.upserted:${tripId}`,
        `thread.upserted:${directId}`,
        `thread.upserted:${groupId}`,
        `message.upserted:${cancelledMsg.id}`,
        `message.upserted:${leftMsg.id}`,
      ]),
    );
    // Out of the group, the rider no longer gets its news.
    expect(await asViewer(sara.id, (ctx) => buildEvent(ctx, sara.id, { type: 'message.upserted', messageId: leftMsg.id }))).toBeNull();
    await expectServiceError(
      asViewer(sara.id, (ctx) => cancelBookingRecord(ctx, bookingId, 'rider')),
      'conflict',
    );
  });

  it("counts a driver's cancellation of an accepted booking against their reliability", async () => {
    const { ali, sara, noor, tripId } = await rideWorld();
    const zainab = await insertUser(api);
    const first = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    await insertBooking(api, tripId, noor.id, { status: 'confirmed' });
    const request = await insertBooking(api, tripId, zainab.id);
    await asViewer(zainab.id, (ctx) => cancelBookingRecord(ctx, request, 'rider'));
    expect((await driverStats(ali.id)).reliability).toBe(1);

    const row = await asViewer(ali.id, (ctx) => cancelBookingRecord(ctx, first, 'driver', 'Change of plan'));
    expect(row).toMatchObject({ status: 'cancelled', cancelled_by: 'driver', cancel_reason: 'Change of plan' });
    expect((await driverStats(ali.id)).reliability).toBe(0.5);
    const driver = must((await asViewer(sara.id, (ctx) => buildDrivers(ctx, [ali.id]))).get(ali.id));
    expect(driver.reliability).toBe(0.5);
    const msg = await lastMessageIn(row.thread_id);
    expect([msg.system_key, msg.system_user_params]).toEqual(['system.bookingCancelled', { name: ali.id }]);
  });

  it('starts a trip and picks a rider up once; steps out of order are conflicts', async () => {
    const { ali, sara, noor, tripId } = await rideWorld();
    const bookingId = await insertBooking(api, tripId, sara.id);
    await asViewer(ali.id, (ctx) => confirmBooking(ctx, bookingId));
    const request = await insertBooking(api, tripId, noor.id);
    const groupId = must(await groupOf(tripId));
    await expectServiceError(
      asViewer(ali.id, (ctx) => pickUpRecord(ctx, bookingId)),
      'conflict',
    );
    await takeEvents(api);

    const started = await asViewer(ali.id, (ctx) => startTripRecord(ctx, tripId));
    expect(started).toMatchObject({ status: 'in_progress', started_at: THURSDAY_NOON });
    let events = await takeEvents(api);
    for (const id of [ali.id, sara.id]) {
      expect(refsOf(events, id)).toEqual(expect.arrayContaining([`trip.upserted:${tripId}`, `live.updated:${tripId}`]));
    }
    expect(refsOf(events, noor.id)).toEqual([`trip.upserted:${tripId}`]);
    await expectServiceError(
      asViewer(ali.id, (ctx) => startTripRecord(ctx, tripId)),
      'conflict',
    );

    api.clock.advance(600_000);
    const picked = await asViewer(ali.id, (ctx) => pickUpRecord(ctx, bookingId));
    expect(picked.picked_up_at).toBe(api.clock.iso());
    const pickedMsg = await lastMessageIn(groupId);
    expect([pickedMsg.system_key, pickedMsg.system_user_params]).toEqual(['system.pickedUp', { name: sara.id }]);
    events = await takeEvents(api);
    expect(refsOf(events, sara.id)).toEqual(
      sorted([`booking.upserted:${bookingId}`, `live.updated:${tripId}`, `message.upserted:${pickedMsg.id}`, `thread.upserted:${groupId}`]),
    );

    api.clock.advance(60_000);
    const again = await asViewer(ali.id, (ctx) => pickUpRecord(ctx, bookingId));
    expect(again.picked_up_at).toBe(picked.picked_up_at);
    expect(await takeEvents(api)).toEqual([]);
    expect((await messagesIn(groupId)).map((m) => m.system_key)).toEqual(['system.riderJoined', 'system.tripStarted', 'system.pickedUp']);
    await expectServiceError(
      asViewer(ali.id, (ctx) => pickUpRecord(ctx, request)),
      'conflict',
    );
  });

  it('completes a trip: riders picked up complete, the others are no-shows, open requests are cancelled', async () => {
    const { ali, sara, noor, tripId } = await rideWorld({ status: 'in_progress' });
    const zainab = await insertUser(api);
    const picked = await insertBooking(api, tripId, sara.id, { status: 'confirmed', pickedUpAt: THURSDAY_NOON });
    const missed = await insertBooking(api, tripId, noor.id, { status: 'confirmed' });
    const open = await insertBooking(api, tripId, zainab.id);
    const groupId = must(await asViewer(ali.id, (ctx) => ensureGroupThread(ctx, tripId))).id;
    await asViewer(ali.id, (ctx) => recordDriverPosition(ctx, ali.id, KARRADA));
    await takeEvents(api);
    api.clock.advance(3_600_000);

    const done = await asViewer(ali.id, (ctx) => completeTripRecord(ctx, tripId));
    expect(done).toMatchObject({ status: 'completed', completed_at: api.clock.iso() });
    expect((await bookingState(picked)).status).toBe('completed');
    expect((await bookingState(missed)).status).toBe('no_show');
    const openState = await bookingState(open);
    expect(openState).toMatchObject({ status: 'cancelled', cancelled_by: 'driver' });
    const openMsg = await lastMessageIn(openState.thread_id);
    expect([openMsg.system_key, openMsg.system_user_params]).toEqual(['system.bookingCancelled', { name: ali.id }]);
    expect(await driverStats(ali.id)).toEqual({ completed_trips: 1, reliability: 1 });
    const [{ n }] = await api.db<{ n: number }[]>`select count(*)::int as n from app.trip_live where trip_id = ${tripId}::uuid`;
    expect(n).toBe(0);
    expect((await messagesIn(groupId)).map((m) => m.system_key)).toEqual(['system.tripCompleted']);

    const events = await takeEvents(api);
    expect(refsOf(events, zainab.id)).toEqual(expect.arrayContaining([`trip.upserted:${tripId}`, `booking.upserted:${open}`]));
    expect(refsOf(events, zainab.id)).not.toContain(`live.updated:${tripId}`);
    for (const id of [ali.id, sara.id, noor.id]) expect(refsOf(events, id)).toContain(`live.updated:${tripId}`);
    await expectServiceError(
      asViewer(ali.id, (ctx) => completeTripRecord(ctx, tripId)),
      'conflict',
    );
  });

  it('cancels a trip with every open booking and tells everyone why', async () => {
    const { ali, sara, noor, tripId } = await rideWorld();
    const accepted = await insertBooking(api, tripId, sara.id);
    await asViewer(ali.id, (ctx) => confirmBooking(ctx, accepted));
    const open = await insertBooking(api, tripId, noor.id);
    await takeEvents(api);

    const row = await asViewer(ali.id, (ctx) => cancelTripRecord(ctx, tripId, 'Car broke down'));
    expect(row).toMatchObject({ status: 'cancelled', cancel_reason: 'Car broke down' });
    for (const id of [accepted, open]) {
      const state = await bookingState(id);
      expect(state).toMatchObject({ status: 'cancelled', cancelled_by: 'driver', cancel_reason: 'Car broke down' });
      const msg = await lastMessageIn(state.thread_id);
      expect([msg.system_key, msg.system_user_params]).toEqual(['system.bookingCancelled', { name: ali.id }]);
    }
    const groupMsg = await lastMessageIn(await groupOf(tripId));
    expect([groupMsg.system_key, groupMsg.system_params]).toEqual(['system.tripCancelled', { reason: 'Car broke down' }]);
    expect((await driverStats(ali.id)).reliability).toBe(0);
    const events = await takeEvents(api);
    for (const id of [ali.id, sara.id, noor.id]) expect(refsOf(events, id)).toContain(`trip.upserted:${tripId}`);
    await expectServiceError(
      asViewer(ali.id, (ctx) => cancelTripRecord(ctx, tripId)),
      'conflict',
    );
  });
});

// --- operations: price offers -----------------------------------------------------------------

describe('ops: price offers', () => {
  async function offerWorld() {
    const world = await rideWorld();
    const bookingId = await insertBooking(api, world.tripId, world.sara.id);
    const threadId = await insertThread(api, 'direct', [world.sara.id, world.ali.id], { tripId: world.tripId, bookingId });
    await api.db`update app.bookings set thread_id = ${threadId}::uuid where id = ${bookingId}::uuid`;
    const t0 = api.clock.now();
    const fromSara = await insertMessage(api, threadId, world.sara.id, {
      priceOffer: { amount: 5000, currency: 'IQD', per: 'seat', bookingId },
      createdAt: iso(t0 - 60_000),
    });
    const fromAli = await insertMessage(api, threadId, world.ali.id, {
      priceOffer: { amount: 6000, currency: 'IQD', per: 'seat', bookingId },
      createdAt: iso(t0 - 30_000),
    });
    return { ...world, bookingId, threadId, fromSara, fromAli };
  }

  it('accepting an offer withdraws the other pending offers, records the price on the booking and posts it', async () => {
    const w = await offerWorld();
    const accepted = await asViewer(w.sara.id, (ctx) => acceptOffer(ctx, w.fromAli));
    expect(accepted.price_offer).toEqual({
      amount: 6000,
      currency: 'IQD',
      per: 'seat',
      status: 'accepted',
      bookingId: w.bookingId,
      respondedAt: THURSDAY_NOON,
    });
    const views = await asViewer(w.ali.id, (ctx) => buildMessages(ctx, w.ali.id, [w.fromSara, w.fromAli]));
    expect(views.get(w.fromSara)?.priceOffer).toEqual({
      amount: 5000,
      currency: 'IQD',
      per: 'seat',
      status: 'withdrawn',
      bookingId: w.bookingId,
      respondedAt: THURSDAY_NOON,
    });
    const booking = must((await asViewer(w.sara.id, (ctx) => buildBookings(ctx, w.sara.id, [w.bookingId]))).get(w.bookingId));
    expect(booking.agreedPrice).toEqual({ amount: 6000, currency: 'IQD', per: 'seat', agreedAt: THURSDAY_NOON });
    const posted = await lastMessageIn(w.threadId);
    expect([posted.system_key, posted.system_params]).toEqual(['system.priceAgreed', { amount: 6000, per: 'seat', currency: 'IQD' }]);

    const expected = sorted([
      `message.upserted:${w.fromAli}`,
      `message.upserted:${w.fromSara}`,
      `message.upserted:${posted.id}`,
      `thread.upserted:${w.threadId}`,
      `booking.upserted:${w.bookingId}`,
    ]);
    const events = await takeEvents(api);
    expect(refsOf(events, w.sara.id)).toEqual(expected);
    expect(refsOf(events, w.ali.id)).toEqual(expected);
    await expectServiceError(
      asViewer(w.sara.id, (ctx) => acceptOffer(ctx, w.fromAli)),
      'conflict',
    );
    await expectServiceError(
      asViewer(w.ali.id, (ctx) => acceptOffer(ctx, w.fromSara)),
      'conflict',
    );
  });

  it('declines an offer once, and refuses messages that are not offers', async () => {
    const w = await offerWorld();
    const declined = await asViewer(w.sara.id, (ctx) => declineOffer(ctx, w.fromAli));
    expect(declined.price_offer).toMatchObject({ status: 'declined', respondedAt: THURSDAY_NOON });
    const events = await takeEvents(api);
    expect(refsOf(events, w.ali.id)).toEqual([`message.upserted:${w.fromAli}`]);
    expect(refsOf(events, w.sara.id)).toEqual([`message.upserted:${w.fromAli}`]);
    expect((await bookingState(w.bookingId)).agreed_price).toBeNull();
    const views = await asViewer(w.sara.id, (ctx) => buildMessages(ctx, w.sara.id, [w.fromSara]));
    expect(views.get(w.fromSara)?.priceOffer?.status).toBe('pending');

    await expectServiceError(
      asViewer(w.sara.id, (ctx) => declineOffer(ctx, w.fromAli)),
      'conflict',
    );
    await expectServiceError(
      asViewer(w.sara.id, (ctx) => acceptOffer(ctx, w.fromAli)),
      'conflict',
    );
    const text = await insertMessage(api, w.threadId, w.ali.id, { text: 'Hi' });
    await expectServiceError(
      asViewer(w.sara.id, (ctx) => declineOffer(ctx, text)),
      'not_found',
    );
    await expectServiceError(
      asViewer(w.sara.id, (ctx) => acceptOffer(ctx, randomUUID())),
      'not_found',
    );
  });

  it("withdraws only the sender's pending offers", async () => {
    const w = await offerWorld();
    expect(await asViewer(w.sara.id, (ctx) => withdrawPendingOffers(ctx, w.threadId, w.sara.id))).toEqual([w.fromSara]);
    const views = await asViewer(w.sara.id, (ctx) => buildMessages(ctx, w.sara.id, [w.fromSara, w.fromAli]));
    expect(views.get(w.fromSara)?.priceOffer?.status).toBe('withdrawn');
    expect(views.get(w.fromAli)?.priceOffer?.status).toBe('pending');
    const events = await takeEvents(api);
    expect(refsOf(events, w.ali.id)).toEqual([`message.upserted:${w.fromSara}`]);
    expect(await asViewer(w.sara.id, (ctx) => withdrawPendingOffers(ctx, w.threadId, w.sara.id))).toEqual([]);
  });

  it('refuses to agree on a price for a booking that is no longer active', async () => {
    const w = await offerWorld();
    await api.db`update app.bookings set status = 'cancelled', cancelled_by = 'rider' where id = ${w.bookingId}::uuid`;
    await expectServiceError(
      asViewer(w.sara.id, (ctx) => acceptOffer(ctx, w.fromAli)),
      'conflict',
    );
    const views = await asViewer(w.sara.id, (ctx) => buildMessages(ctx, w.sara.id, [w.fromAli, w.fromSara]));
    expect([views.get(w.fromAli)?.priceOffer?.status, views.get(w.fromSara)?.priceOffer?.status]).toEqual(['pending', 'pending']);
  });
});

// --- operations: reputation, reviews ----------------------------------------------------------

describe('ops: reputation', () => {
  it('adds points, never below zero, and tells the user', async () => {
    const sara = await insertUser(api, { reputation: 3 });
    expect(await asViewer(null, (ctx) => addReputation(ctx, sara.id, 5))).toBe(8);
    expect(await asViewer(null, (ctx) => addReputation(ctx, sara.id, -20))).toBe(0);
    const events = await takeEvents(api);
    expect(events.map((e) => [e.userId, describeRef(e.ref)])).toEqual([
      [sara.id, 'me.updated'],
      [sara.id, 'me.updated'],
    ]);
    const gone = await insertUser(api, { deleted: true });
    expect(await asViewer(null, (ctx) => addReputation(ctx, gone.id, 5))).toBeNull();
    expect(await asViewer(null, (ctx) => addReputation(ctx, randomUUID(), 5))).toBeNull();
    expect(await takeEvents(api)).toEqual([]);
  });
});

describe('reviews', () => {
  it("shows a review with its author's public profile, a deleted author as \"Deleted user\"", async () => {
    const { ali, sara, noor, tripId } = await rideWorld({ status: 'completed' });
    const b1 = await insertBooking(api, tripId, sara.id, { status: 'completed' });
    const b2 = await insertBooking(api, tripId, noor.id, { status: 'completed' });
    await api.db`update app.users set deleted_at = ${THURSDAY_NOON}::timestamptz where id = ${noor.id}::uuid`;
    const [r1] = await api.db<{ id: ID }[]>`
      insert into app.reviews (booking_id, author_id, subject_id, stars, comment, created_at)
      values (${b1}::uuid, ${sara.id}::uuid, ${ali.id}::uuid, 5, 'Very kind', ${THURSDAY_NOON}::timestamptz)
      returning id`;
    const [r2] = await api.db<{ id: ID }[]>`
      insert into app.reviews (booking_id, author_id, subject_id, stars, created_at)
      values (${b2}::uuid, ${noor.id}::uuid, ${ali.id}::uuid, 4, ${THURSDAY_NOON}::timestamptz)
      returning id`;
    const reviews = await asViewer(ali.id, (ctx) => buildReviews(ctx, [r1.id, r2.id]), 'ar');
    expect(reviews.get(r1.id)).toEqual({
      id: r1.id,
      bookingId: b1,
      author: expect.objectContaining({ id: sara.id, displayName: 'Sara Ahmed' }),
      stars: 5,
      comment: 'Very kind',
      createdAt: THURSDAY_NOON,
    });
    expect(reviews.get(r2.id)).toMatchObject({ stars: 4, author: { id: noor.id, displayName: DELETED.ar } });
    expect(reviews.get(r2.id)?.comment).toBeUndefined();
    expect(containsText([...reviews.values()], must(sara.phone)) || containsText([...reviews.values()], 'Noor')).toBe(false);
  });
});
