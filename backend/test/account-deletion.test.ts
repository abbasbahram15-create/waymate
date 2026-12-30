/**
 * Account deletion (backend/src/services/account-deletion.ts, docs/BACKEND_PLAN.md §11), with the real API:
 * people sign up, a driver posts a trip, riders book, chat, and one account is deleted; then the others
 * are checked, and the whole database is searched for what must be gone.
 */
import type {
  Booking,
  BookingWithContext,
  ChatMessage,
  ChatThread,
  DriverProfile,
  DriverProfileInput,
  HazardReport,
  Me,
  NewTripInput,
  PublicProfile,
  ServiceEvent,
  Trip,
} from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { purgeQueuedDocuments } from '../src/services/account-deletion';
import { insertBlock, insertBooking, insertDriver, insertReport, insertTrip, readEvents, tomorrow } from './fixtures';
import { createTestBackend, eventsSettled, expectServiceError, KARRADA, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const HOME_EXACT = { latitude: 33.30651, longitude: 44.42683 };
const WORK_EXACT = { latitude: 33.31724, longitude: 44.34953 };
const TRIP_START = { latitude: 33.29917, longitude: 44.42379 };
const PICKUP = { latitude: 33.31213, longitude: 44.43027 };
const DROPOFF = { latitude: 33.32219, longitude: 44.33761 };
const PLATE = 'بغداد ٤٥٦٧٨٩';
const AVATAR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const PROFILE: DriverProfileInput = {
  vehicle: { make: 'Kia', model: 'Cerato', color: 'white', year: 2020, plate: PLATE, seats: 4, hasAirConditioning: true },
  bases: [
    { kind: 'home', exact: HOME_EXACT, areaName: '14 Street, house 7' },
    { kind: 'work', exact: WORK_EXACT },
  ],
  bio: 'I drive to Mansour every morning.',
  preferences: { smokingAllowed: false, luggageOk: true, note: 'No pets please' },
};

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

function newTrip(overrides: Partial<NewTripInput> = {}): NewTripInput {
  return {
    date: tomorrow(api),
    departureTime: '07:45',
    flexMinutes: 10,
    from: { label: 'Street 62, house 14 (my home)', location: TRIP_START },
    to: { label: 'Mansour, my office', location: { latitude: 33.31719, longitude: 44.33913 } },
    seatsTotal: 3,
    note: 'Call me at the gate',
    ...overrides,
  };
}

async function verifiedDriver(name = 'Ali Hassan') {
  const me = await api.signUp({ name });
  await me.client.call('profile.updateMe', { avatarUrl: AVATAR, homePlace: { id: 'place-home', name: 'My house', kind: 'home', location: HOME_EXACT } });
  await me.client.call('rides.upsertDriverProfile', PROFILE);
  const docs = [];
  for (const kind of ['driving_license', 'taxi_permit', 'vehicle_registration'] as const) {
    docs.push({ kind, uri: (await me.client.upload(PNG)).uri });
  }
  await me.client.call('rides.submitVerification', docs);
  return me;
}

const request = (rider: TestUser, tripId: string, extra: Record<string, unknown> = {}) =>
  rider.client.call<Booking>('rides.requestBooking', {
    tripId,
    seats: 1,
    pickup: { label: 'Bab Al-Sharqi, gate of building 9', location: PICKUP },
    dropoff: { label: 'Home of my aunt, 3rd floor', location: DROPOFF },
    note: 'Blue door',
    ...extra,
  });

const messages = (user: TestUser, threadId: string) => user.client.call<ChatMessage[]>('chat.listMessages', threadId);
const systemKeys = async (user: TestUser, threadId: string) => (await messages(user, threadId)).map((m) => m.systemKey).filter(Boolean);

/**
 * `realtime.poll` after `cursor`. Events become visible once no older transaction of the whole database server is
 * still open and other test files run at the same time, so this first waits for the stored events to settle, then
 * asks again until `done` says the events it expects have arrived (never "until any event arrives"), up to 5 s.
 */
async function pollEvents(
  user: TestUser,
  cursor: string,
  done: (events: ServiceEvent[]) => boolean,
): Promise<{ events: ServiceEvent[] }> {
  await eventsSettled(api.db);
  const deadline = Date.now() + 5000;
  for (;;) {
    const answer = await user.client.call<{ events: ServiceEvent[] }>('realtime.poll', cursor);
    if (done(answer.events) || Date.now() > deadline) return answer;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const has = (type: ServiceEvent['type']) => (events: ServiceEvent[]) => events.some((e) => e.type === type);

/** Every row of every table of the app schema as text, one string per table. */
async function dumpAll(): Promise<Record<string, string>> {
  const tables = await api.db<{ name: string }[]>`select tablename as name from pg_tables where schemaname = 'app' order by 1`;
  const out: Record<string, string> = {};
  for (const t of tables) {
    const rows = await api.db.unsafe<{ row: string }[]>(`select x::text as row from app.${t.name} x`);
    out[t.name] = rows.map((r) => r.row).join('\n');
  }
  return out;
}

function expectAbsent(dump: Record<string, string>, secrets: Record<string, string>): void {
  const found: string[] = [];
  for (const [table, text] of Object.entries(dump)) {
    for (const [label, secret] of Object.entries(secrets)) if (text.includes(secret)) found.push(`${table} contains ${label}`);
  }
  expect(found).toEqual([]);
}

describe('deleteAccount: the driver deletes', () => {
  async function scene() {
    const driver = await verifiedDriver();
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await api.signUp({ name: 'Noor Haddad' });
    const trip = await driver.client.call<Trip>('rides.postTrip', newTrip());
    const second = await driver.client.call<Trip>('rides.postTrip', newTrip({ departureTime: '17:30', note: undefined }));
    const confirmed = await request(sara, trip.id);
    await driver.client.call('rides.respondToBooking', confirmed.id, true);
    const open = await request(noor, trip.id);
    const threadWithSara = await sara.client.call<ChatThread>('chat.openDirectThread', driver.id, { tripId: trip.id, bookingId: confirmed.id });
    await sara.client.call('chat.send', threadWithSara.id, { kind: 'text', text: 'See you tomorrow', clientId: 'c-1' });
    await driver.client.call('chat.send', threadWithSara.id, { kind: 'location', location: { label: 'My house', location: HOME_EXACT }, clientId: 'c-2' });
    return { driver, sara, noor, trip, second, confirmed, open, threadWithSara };
  }

  it('cancels the trips and bookings with the usual messages, and shows the person as "Deleted user"', async () => {
    const s = await scene();
    await api.db`delete from app.user_events`;
    await s.driver.client.call('auth.deleteAccount');

    const myTrips = await api.db<{ id: string; status: string }[]>`select id, status from app.trips where driver_id = ${s.driver.id}::uuid order by id`;
    expect(myTrips.map((t) => t.status)).toEqual(['cancelled', 'cancelled']);
    const bookings = await api.db<{ id: string; status: string; cancelled_by: string | null }[]>`
      select id, status, cancelled_by from app.bookings order by created_at`;
    expect(bookings.map((b) => [b.status, b.cancelled_by])).toEqual([
      ['cancelled', 'driver'],
      ['cancelled', 'driver'],
    ]);

    // Sara: her chat survives, the name is "Deleted user", the system message says who cancelled.
    const threads = await s.sara.client.call<ChatThread[]>('chat.listThreads');
    const direct = threads.find((t) => t.id === s.threadWithSara.id);
    expect(direct?.participants.map((p) => p.displayName)).toContain('Deleted user');
    expect(JSON.stringify(threads)).not.toContain('Ali');
    const list = await messages(s.sara, s.threadWithSara.id);
    expect(list.find((m) => m.text === 'See you tomorrow')).toBeDefined();
    const cancelled = list.find((m) => m.systemKey === 'system.bookingCancelled');
    expect(cancelled?.systemParams?.name).toBe('Deleted user');
    expect(await systemKeys(s.sara, s.threadWithSara.id)).toContain('system.bookingConfirmed');
    // Noor was only waiting for an answer; she is told too.
    const noorBooking = (await s.noor.client.call<BookingWithContext[]>('rides.listMyBookings'))[0];
    expect(noorBooking.booking.status).toBe('cancelled');
    expect(noorBooking.driver.profile.displayName).toBe('Deleted user');
    expect(noorBooking.driver.userId).toBe(s.driver.id);

    // The driver's public face is neutral.
    const profile = await s.sara.client.call<DriverProfile>('rides.getDriver', s.driver.id);
    expect(profile.profile.displayName).toBe('Deleted user');
    expect(profile.bases).toEqual([]);
    expect(profile.bio).toBeUndefined();
    expect(profile.preferences?.note).toBeUndefined();
    expect(profile.profile.avatarUrl).toBeUndefined();
    expect((await s.sara.client.call<PublicProfile>('profile.getPublicProfile', s.driver.id)).displayName).toBe('Deleted user');
    expect(await s.noor.client.call<Trip[]>('rides.listDriverTrips', s.driver.id)).toEqual([]);
    await expectServiceError(s.noor.client.call('rides.requestBooking', { tripId: s.second.id, seats: 1, pickup: { label: 'x', location: PICKUP } }), 'conflict');
    const around = await s.noor.client.call<unknown[]>('rides.listNearbyDrivers', { center: KARRADA, radiusM: 20_000 });
    expect(around).toEqual([]);
  });

  it('tells the other side through realtime: cancelled bookings, the trip, and a refreshed chat', async () => {
    const s = await scene();
    await eventsSettled(api.db);
    const start = (await s.sara.client.call<{ cursor: string }>('realtime.poll')).cursor;
    await s.driver.client.call('auth.deleteAccount');
    const { events } = await pollEvents(
      s.sara,
      start,
      (list) => ['booking.upserted', 'trip.upserted', 'message.upserted', 'thread.upserted'].every((t) => list.some((e) => e.type === t)),
    );
    const booking = events.find((e): e is Extract<ServiceEvent, { type: 'booking.upserted' }> => e.type === 'booking.upserted');
    expect(booking?.booking.status).toBe('cancelled');
    expect(booking?.booking.cancelledBy).toBe('driver');
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['trip.upserted', 'message.upserted', 'thread.upserted']));
    const thread = events.find((e): e is Extract<ServiceEvent, { type: 'thread.upserted' }> => e.type === 'thread.upserted' && e.thread.id === s.threadWithSara.id);
    expect(thread?.thread.participants.map((p) => p.displayName)).toContain('Deleted user');
    expect(JSON.stringify(events)).not.toContain('Ali');
    // The deleted person's own events are gone.
    expect(await readEvents(api, s.driver.id)).toEqual([]);
  });

  it('leaves nothing of the person in the database: phone, name, avatar, places, plate, documents, sessions', async () => {
    const s = await scene();
    const stored = await api.db<{ storage_path: string }[]>`select storage_path from app.verification_docs where user_id = ${s.driver.id}::uuid`;
    expect(stored).toHaveLength(3);
    for (const d of stored) expect(await api.deps.documents.get(d.storage_path)).not.toBeNull();
    await api.db`insert into app.devices (user_id, expo_push_token, platform, language, created_at, last_seen_at)
      values (${s.driver.id}::uuid, 'ExponentPushToken[abc]', 'ios', 'en', ${api.clock.iso()}::timestamptz, ${api.clock.iso()}::timestamptz)`;

    const [photo] = await api.db<{ id: string }[]>`select id from app.avatars where user_id = ${s.driver.id}::uuid`;
    expect((await api.fetch(`/v1/avatars/${photo.id}`)).status).toBe(200);

    await s.driver.client.call('auth.deleteAccount');

    // The stored photo is gone, and its address answers 404.
    expect(await api.db`select 1 from app.avatars`).toHaveLength(0);
    expect((await api.fetch(`/v1/avatars/${photo.id}`)).status).toBe(404);
    const [user] = await api.db<Record<string, unknown>[]>`select * from app.users where id = ${s.driver.id}::uuid`;
    expect(user).toMatchObject({
      phone_e164: null,
      display_name: '',
      alt_names: {},
      avatar_url: null,
      home_place: null,
      work_place: null,
      reputation: 0,
      visibility: 'ghost',
    });
    expect(user.deleted_at).not.toBeNull();
    expect(await api.db`select 1 from app.driver_bases where user_id = ${s.driver.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.driver_bases_private`).toHaveLength(0);
    expect(await api.db`select 1 from app.verification_docs`).toHaveLength(0);
    expect(await api.db`select 1 from app.uploads`).toHaveLength(0);
    expect(await api.db`select 1 from app.devices`).toHaveLength(0);
    expect(await api.db`select 1 from app.document_deletions`).toHaveLength(0);
    for (const d of stored) expect(await api.deps.documents.get(d.storage_path)).toBeNull();
    const [car] = await api.db<{ plate_full: string; bio: string | null; preference_note: string | null }[]>`
      select plate_full, bio, preference_note from app.drivers where user_id = ${s.driver.id}::uuid`;
    expect(car).toEqual({ plate_full: 'XX', bio: null, preference_note: null });
    const sessions = await api.db<{ revoked_at: string | null }[]>`select revoked_at from app.sessions where user_id = ${s.driver.id}::uuid`;
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((x) => x.revoked_at !== null)).toBe(true);

    const dump = await dumpAll();
    expectAbsent(dump, {
      phone: s.driver.phone,
      'phone without +964': s.driver.phone.slice(4),
      name: 'Ali Hassan',
      'first name': 'Ali ',
      plate: '٤٥٦٧٨٩',
      'plate key': '456789',
      avatar: AVATAR.slice(0, 40),
      'home latitude': String(HOME_EXACT.latitude),
      'home longitude': String(HOME_EXACT.longitude),
      'work latitude': String(WORK_EXACT.latitude),
      'trip start latitude': String(TRIP_START.latitude),
      'trip start label': 'Street 62, house 14',
      'trip note': 'Call me at the gate',
      'house label': 'My house',
      'driver bio': 'I drive to Mansour',
      'base label': '14 Street, house 7',
    });
    // The other people's data is not touched by the search above.
    expect(dump.users).toContain('Sara Ahmed');
  });

  it('ends every session of the person, and the phone number can start a new account', async () => {
    const s = await scene();
    const second = api.client((await api.client().call<{ session: { token: string } }>('auth.verifyCode', ...(await codeFor(s.driver.phone)))).session.token);
    await expect(second.call('profile.getMe')).resolves.toBeDefined();
    await s.driver.client.call('auth.deleteAccount');
    for (const client of [s.driver.client, second]) {
      await expectServiceError(client.call('profile.getMe'), 'unauthorized');
      await expectServiceError(client.call('realtime.poll', '0:0'), 'unauthorized');
    }
    await expect(api.client(s.driver.token).call('auth.getSession')).resolves.toBeNull();
    // The same number starts over as a new person.
    const again = await api.signUp({ name: 'Ali Again', phone: s.driver.phone });
    expect(again.id).not.toBe(s.driver.id);
    const me = await again.client.call<Me>('profile.getMe');
    expect(me.displayName).toBe('Ali Again');
    expect(me.hasDriverProfile).toBe(false);
  });

  it('keeps chat texts and the booking history for the others, with places reduced to their area', async () => {
    const s = await scene();
    await s.driver.client.call('auth.deleteAccount');
    const list = await messages(s.sara, s.threadWithSara.id);
    expect(list.map((m) => m.kind)).not.toContain('location');
    const booking = await s.sara.client.call<BookingWithContext>('rides.getBooking', s.confirmed.id);
    expect(booking.booking.status).toBe('cancelled');
    // Her own pickup stays as she typed it.
    expect(booking.booking.pickup.location).toEqual(PICKUP);
    const trip = await s.sara.client.call<Trip>('rides.getTrip', s.trip.id);
    expect(trip.status).toBe('cancelled');
    expect(JSON.stringify(trip)).not.toContain('Street 62');
    expect(JSON.stringify(trip)).not.toContain(String(TRIP_START.latitude));
  });

  async function codeFor(phone: string): Promise<[string, string]> {
    const anon = api.client();
    const { requestId } = await anon.call<{ requestId: string }>('auth.requestCode', phone);
    api.clock.advance(61_000);
    return [requestId, api.otp.lastCode(phone) ?? ''];
  }
});

describe('deleteAccount: the rider deletes', () => {
  async function scene() {
    const driver = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, driver.id);
    const other = await api.signUp({ name: 'Other Driver' });
    await insertDriver(api, other.id);
    const rider = await api.signUp({ name: 'Sara Ahmed' });
    const friend = await api.signUp({ name: 'Noor Haddad' });
    const tripA = await insertTrip(api, driver.id, { seatsTotal: 2 });
    const tripB = await insertTrip(api, other.id, { seatsTotal: 2, date: tomorrow(api), departureTime: '09:00' });
    await rider.client.call('profile.updateMe', { avatarUrl: AVATAR, homePlace: { id: 'place-home', name: 'Sara home', kind: 'home', location: HOME_EXACT } });
    const confirmed = await request(rider, tripA);
    await driver.client.call('rides.respondToBooking', confirmed.id, true);
    const open = await request(rider, tripB);
    const thread = await rider.client.call<ChatThread>('chat.openDirectThread', driver.id, { tripId: tripA, bookingId: confirmed.id });
    await rider.client.call('chat.send', thread.id, { kind: 'text', text: 'Hello driver', clientId: 'c-1' });
    await rider.client.call('chat.send', thread.id, { kind: 'location', location: { label: 'Where I am', location: PICKUP }, clientId: 'c-2' });
    return { driver, other, rider, friend, tripA, tripB, confirmed, open, thread };
  }

  it('cancels the rider’s open bookings, frees the seat, and tells the drivers', async () => {
    const s = await scene();
    await api.db`delete from app.user_events`;
    await s.rider.client.call('auth.deleteAccount');

    const rows = await api.db<{ id: string; status: string; cancelled_by: string | null }[]>`select id, status, cancelled_by from app.bookings`;
    expect(rows.map((r) => [r.status, r.cancelled_by])).toEqual([
      ['cancelled', 'rider'],
      ['cancelled', 'rider'],
    ]);
    const trip = await s.friend.client.call<Trip>('rides.getTrip', s.tripA);
    expect(trip.seatsBooked).toBe(0);
    expect(trip.status).toBe('scheduled');

    // The driver sees a cancelled booking by "Deleted user", in the booking and in the chat.
    const list = await s.driver.client.call<BookingWithContext[]>('rides.listTripBookings', s.tripA);
    expect(list[0].booking.status).toBe('cancelled');
    expect(list[0].rider.displayName).toBe('Deleted user');
    const chat = await messages(s.driver, s.thread.id);
    const note = chat.find((m) => m.systemKey === 'system.bookingCancelled');
    expect(note?.systemParams?.name).toBe('Deleted user');
    expect(chat.find((m) => m.text === 'Hello driver')).toBeDefined();
    expect(chat.map((m) => m.kind)).not.toContain('location');
    const { events } = await pollEvents(s.driver, '0:0', has('booking.upserted'));
    const ids = events.filter((e) => e.type === 'booking.upserted').map((e) => (e as { booking: Booking }).booking.status);
    expect(ids).toContain('cancelled');
    expect(JSON.stringify(events)).not.toContain('Sara');
  });

  it('removes what only the rider had: reports, votes, blocks, presence, devices, uploads, rate counters', async () => {
    const s = await scene();
    const rider = s.rider;
    const report = await rider.client.call<HazardReport>('reports.create', { type: 'hazard', location: KARRADA });
    const friendReport = await s.friend.client.call<HazardReport>('reports.create', { type: 'traffic', location: KARRADA });
    await rider.client.call('reports.vote', friendReport.id, 'still_there');
    await rider.client.call('reports.thank', friendReport.id);
    await s.friend.client.call('reports.vote', report.id, 'still_there');
    await rider.client.call('profile.block', s.other.id);
    await insertBlock(api, s.friend.id, rider.id);
    await rider.client.call('presence.updateMyLocation', KARRADA);
    await api.db`insert into app.devices (user_id, expo_push_token, platform, language, created_at, last_seen_at)
      values (${rider.id}::uuid, 'ExponentPushToken[xyz]', 'android', 'en', ${api.clock.iso()}::timestamptz, ${api.clock.iso()}::timestamptz)`;
    await rider.client.upload(PNG);
    await api.db`insert into app.notification_outbox (user_id, kind, payload, send_after, created_at)
      values (${rider.id}::uuid, 'booking', '{}'::jsonb, ${api.clock.iso()}::timestamptz, ${api.clock.iso()}::timestamptz)`;
    await eventsSettled(api.db);
    const friendStart = (await s.friend.client.call<{ cursor: string }>('realtime.poll')).cursor;

    await rider.client.call('auth.deleteAccount');

    expect(await api.db`select 1 from app.reports where reporter_id = ${rider.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.reports where id = ${friendReport.id}::uuid`).toHaveLength(1);
    expect(await api.db`select 1 from app.report_votes where user_id = ${rider.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.report_thanks where user_id = ${rider.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.user_blocks`).toHaveLength(0);
    expect(await api.db`select 1 from app.presence`).toHaveLength(0);
    expect(await api.db`select 1 from app.devices`).toHaveLength(0);
    expect(await api.db`select 1 from app.uploads`).toHaveLength(0);
    expect(await api.db`select 1 from app.notification_outbox`).toHaveLength(0);
    expect(await api.db`select 1 from app.rate_hits where key like ${`%${rider.id}`}`).toHaveLength(0);
    expect(await api.db`select 1 from app.idempotency_keys where user_id = ${rider.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.document_deletions`).toHaveLength(0);

    // The friend who voted on the deleted report hears that it is gone.
    const { events } = await pollEvents(s.friend, friendStart, has('report.removed'));
    expect(events).toContainEqual({ type: 'report.removed', reportId: report.id });
    expect(await s.friend.client.call<HazardReport[]>('reports.listNear', KARRADA, 5000)).toHaveLength(1);
  });

  it('reduces the places the rider typed to the 500 m area, and leaves nothing of the person', async () => {
    const s = await scene();
    await s.rider.client.call('auth.deleteAccount');
    const [row] = await api.db<{ pickup_label: string; pickup_lat: number; dropoff_label: string | null; note: string | null }[]>`
      select pickup_label, pickup_lat, dropoff_label, note from app.bookings where id = ${s.confirmed.id}::uuid`;
    expect(row.pickup_label).toBe('Karrada');
    expect(row.pickup_lat).not.toBe(PICKUP.latitude);
    expect(row.note).toBeNull();
    expectAbsent(await dumpAll(), {
      phone: s.rider.phone,
      name: 'Sara Ahmed',
      avatar: AVATAR.slice(0, 40),
      'home place': 'Sara home',
      'pickup label': 'Bab Al-Sharqi',
      'drop-off label': 'Home of my aunt',
      'booking note': 'Blue door',
      'pickup latitude': String(PICKUP.latitude),
      'pickup longitude': String(PICKUP.longitude),
      'drop-off latitude': String(DROPOFF.latitude),
      'shared place': 'Where I am',
    });
  });

  it('lets a rider who was already picked up stay on the trip, which ends normally', async () => {
    const driver = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, driver.id);
    const rider = await api.signUp({ name: 'Sara Ahmed' });
    const tripId = await insertTrip(api, driver.id, { date: api.clock.iso().slice(0, 10), status: 'in_progress' });
    const bookingId = await insertBooking(api, tripId, rider.id, { status: 'confirmed', pickedUpAt: api.clock.iso() });
    await rider.client.call('auth.deleteAccount');
    const [booking] = await api.db<{ status: string }[]>`select status from app.bookings where id = ${bookingId}::uuid`;
    expect(booking.status).toBe('confirmed');
    const done = await driver.client.call<Trip>('rides.completeTrip', tripId);
    expect(done.status).toBe('completed');
    const [after] = await api.db<{ status: string }[]>`select status from app.bookings where id = ${bookingId}::uuid`;
    expect(after.status).toBe('completed');
  });

  it('removes the comments the person wrote in reviews and the reviews about them, but keeps the stars given', async () => {
    const driver = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, driver.id);
    const rider = await api.signUp({ name: 'Sara Ahmed' });
    const tripId = await insertTrip(api, driver.id, { status: 'completed' });
    const bookingId = await insertBooking(api, tripId, rider.id, { status: 'completed' });
    await rider.client.call('rides.rateBooking', bookingId, 5, 'Very kind driver');
    await api.db`
      insert into app.reviews (booking_id, author_id, subject_id, stars, comment, created_at)
      values (${bookingId}::uuid, ${driver.id}::uuid, ${rider.id}::uuid, 4, 'Was late', ${api.clock.iso()}::timestamptz)`;
    await rider.client.call('auth.deleteAccount');
    const reviews = await api.db<{ author_id: string; stars: number; comment: string | null }[]>`select author_id, stars, comment from app.reviews`;
    expect(reviews).toEqual([{ author_id: rider.id, stars: 5, comment: null }]);
    const list = await driver.client.call<{ author: PublicProfile; stars: number }[]>('rides.listDriverReviews', driver.id);
    expect(list.map((r) => [r.author.displayName, r.stars])).toEqual([['Deleted user', 5]]);
  });
});

describe('deleteAccount: edge cases', () => {
  it('needs a signed-in user', async () => {
    await expectServiceError(api.client().call('auth.deleteAccount'), 'unauthorized');
  });

  it('works for a person who only has a profile, and is safe when asked twice at once', async () => {
    const me = await api.signUp({ name: 'Sara Ahmed' });
    const results = await Promise.allSettled([me.client.call('auth.deleteAccount'), me.client.call('auth.deleteAccount')]);
    for (const r of results) {
      if (r.status === 'rejected') expect(String((r.reason as { code?: string }).code)).toBe('unauthorized');
    }
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    const [user] = await api.db<{ deleted_at: string | null; phone_e164: string | null }[]>`select deleted_at, phone_e164 from app.users where id = ${me.id}::uuid`;
    expect(user.deleted_at).not.toBeNull();
    expect(user.phone_e164).toBeNull();
    expect(await api.db`select 1 from app.audit_log where action = 'account.deleted' and target = ${`user:${me.id}`}`).toHaveLength(1);
  });

  it('does not touch other people: their profile, trips, bookings with others and chats stay as they were', async () => {
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await api.signUp({ name: 'Noor Haddad' });
    await insertDriver(api, ali.id);
    const trip = await insertTrip(api, ali.id);
    const booking = await insertBooking(api, trip, noor.id, { status: 'confirmed' });
    const before = await noor.client.call<Me>('profile.getMe');
    await sara.client.call('auth.deleteAccount');
    expect(await noor.client.call<Me>('profile.getMe')).toEqual(before);
    const [row] = await api.db<{ status: string }[]>`select status from app.bookings where id = ${booking}::uuid`;
    expect(row.status).toBe('confirmed');
    expect((await ali.client.call<Trip[]>('rides.listMyTrips'))[0]?.status).toBe('scheduled');
  });

  it('removes report mutes in both directions: the muter keeps no "Deleted user" entry, a deleted muter leaves no rows', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    const aliReport = await insertReport(api, ali.id, { location: KARRADA });
    const noorReport = await insertReport(api, noor.id, { location: KARRADA });
    await sara.client.call('profile.block', `reporter:${aliReport}`);
    await sara.client.call('profile.block', `reporter:${noorReport}`);
    await noor.client.call('profile.block', `reporter:${aliReport}`);
    expect(await sara.client.call<PublicProfile[]>('profile.listBlocked')).toHaveLength(2);

    // The muted reporter deletes the account: their entry is gone from every muter's list, with its row.
    await ali.client.call('auth.deleteAccount');
    expect(await api.db`select 1 from app.report_mutes where muted_id = ${ali.id}::uuid`).toHaveLength(0);
    expect(await sara.client.call<PublicProfile[]>('profile.listBlocked')).toHaveLength(1);
    expect(await noor.client.call('profile.listBlocked')).toEqual([]);

    // The muter deletes the account: nothing of theirs stays behind.
    await sara.client.call('auth.deleteAccount');
    expect(await api.db`select 1 from app.report_mutes where user_id = ${sara.id}::uuid or muted_id = ${sara.id}::uuid`).toHaveLength(0);
    expect(await api.db`select 1 from app.report_mutes`).toHaveLength(0);
  });

  it('listBlocked skips a mute whose person is deleted even if a stale row is left', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const reportId = await insertReport(api, ali.id, { location: KARRADA });
    await sara.client.call('profile.block', `reporter:${reportId}`);
    await api.db`update app.users set deleted_at = ${api.clock.iso()}::timestamptz, display_name = '' where id = ${ali.id}::uuid`;
    expect(await sara.client.call('profile.listBlocked')).toEqual([]);
  });

  it('retries deleting files that could not be removed (queued paths survive until they are)', async () => {
    const driver = await verifiedDriver();
    const documents = api.deps.documents;
    const original = documents.delete.bind(documents);
    let failing = true;
    documents.delete = async (path) => {
      if (failing) throw new Error('store down');
      await original(path);
    };
    try {
      await driver.client.call('auth.deleteAccount');
      const queued = await api.db<{ storage_path: string }[]>`select storage_path from app.document_deletions`;
      expect(queued).toHaveLength(3);
      expect(await api.db`select 1 from app.verification_docs`).toHaveLength(0);
      failing = false;
      expect(await purgeQueuedDocuments(api.deps)).toBe(3);
      expect(await api.db`select 1 from app.document_deletions`).toHaveLength(0);
      for (const q of queued) expect(await documents.get(q.storage_path)).toBeNull();
    } finally {
      documents.delete = original;
    }
  });
});

describe('deleteAccount waits for the same person\'s requests that are already running', () => {
  /** Polls until `count` database sessions are waiting for a lock (the test would hang forever otherwise). */
  async function waitForLockWaiters(count: number): Promise<void> {
    for (let i = 0; i < 200; i += 1) {
      const [row] = await api.db<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`fewer than ${count} requests are waiting for a lock`);
  }

  it('cancels a booking that was still waiting for the trip lock when the deletion started', async () => {
    const driver = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, driver.id);
    const rider = await api.signUp({ name: 'Sara Ahmed' });
    const tripId = await insertTrip(api, driver.id, { seatsTotal: 2 });

    // Hold the trip row the way a busy writer would.
    const held = await api.db.reserve();
    let booking: Promise<Booking> | undefined;
    let deletion: Promise<unknown> | undefined;
    try {
      await held`begin`;
      await held`select id from app.trips where id = ${tripId}::uuid for update`;

      // The rider authenticated and now waits for the trip; then the same rider deletes the account.
      booking = request(rider, tripId);
      booking.catch(() => undefined);
      await waitForLockWaiters(1);
      deletion = rider.client.call('auth.deleteAccount');
      deletion.catch(() => undefined);
      // The deletion must queue behind the running request (without the lock it would not wait at all).
      await waitForLockWaiters(2);
      expect(await api.db`select 1 from app.users where id = ${rider.id}::uuid and deleted_at is not null`).toHaveLength(0);
    } finally {
      await held`commit`;
      held.release();
    }

    await booking;
    await deletion;
    const rows = await api.db<{ status: string; cancelled_by: string | null }[]>`
      select status, cancelled_by from app.bookings where rider_id = ${rider.id}::uuid`;
    expect(rows).toEqual([{ status: 'cancelled', cancelled_by: 'rider' }]);
    expect(await api.db`select 1 from app.users where id = ${rider.id}::uuid and deleted_at is not null`).toHaveLength(1);
    // The seat is free again and later requests with the old token are signed out.
    expect((await api.deps.db`select count(*)::int as n from app.bookings where trip_id = ${tripId}::uuid and status in ('requested', 'confirmed')`)[0].n).toBe(0);
    await expectServiceError(rider.client.call('profile.getMe'), 'unauthorized');
  });

  it('takes the user lock for every call except polling, which only reads and must not hold back other polls', async () => {
    const rider = await api.signUp({ name: 'Sara Ahmed' });
    const held = await api.db.reserve();
    try {
      // The exclusive lock of a deletion in progress, held by hand.
      await held`select pg_advisory_lock(hashtextextended(${`user:${rider.id}`}, 0))`;
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('poll waited for the lock')), 3000));
      await Promise.race([rider.client.call('realtime.poll'), timeout]);
      // Any other call queues behind the lock.
      const me = rider.client.call<Me>('profile.getMe');
      let answered = false;
      void me.then(() => {
        answered = true;
      });
      await waitForLockWaiters(1);
      expect(answered).toBe(false);
      await held`select pg_advisory_unlock(hashtextextended(${`user:${rider.id}`}, 0))`;
      expect((await me).id).toBe(rider.id);
    } finally {
      held.release();
    }
  });

  it('signs a request out that waited for the deletion and finds the session revoked afterwards', async () => {
    const rider = await api.signUp({ name: 'Sara Ahmed' });
    const held = await api.db.reserve();
    let later: Promise<unknown> | undefined;
    try {
      await held`select pg_advisory_lock(hashtextextended(${`user:${rider.id}`}, 0))`;
      later = rider.client.call('profile.getMe');
      later.catch(() => undefined);
      await waitForLockWaiters(1);
      // The deletion commits (as the holder of the lock would have done); the waiting request must notice.
      await api.db`update app.sessions set revoked_at = ${api.clock.iso()}::timestamptz where user_id = ${rider.id}::uuid`;
    } finally {
      await held`select pg_advisory_unlock(hashtextextended(${`user:${rider.id}`}, 0))`;
      held.release();
    }
    await expectServiceError(later, 'unauthorized');
  });
});
