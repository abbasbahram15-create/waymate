/**
 * Privacy and sign-in rules that cut across services (docs/BACKEND_PLAN.md §4 and §5):
 * - the privacy settings reach the server (`visibility`, `shareDriverArea`) and act at once;
 * - blocking a report's author through its handle is a mute, not a block, so it identifies nobody;
 * - riders shown to people who are not on a trip carry an opaque id, not their user id;
 * - blocking someone settles the open booking requests between the two.
 * (Sign-in rules of the same review, P5 and P6, are in auth.test.ts.)
 */
import type { BookingStatus, DriverProfile, DriverSummary, HazardReport, ID, Me, NearbyUser, PublicProfile, Trip } from '@/services/types';
import { carColors } from '@/theme/tokens';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildEvent } from '../src/views';
import {
  HOME_EXACT,
  insertBooking,
  insertDriver,
  insertReport,
  insertTrip,
  insertUser,
  offset,
  readEvents,
  takeEvents,
  withContext,
} from './fixtures';
import { BAGHDAD, createTestBackend, expectServiceError, KARRADA, type TestBackend, THURSDAY_NOON, type TestUser, waitForLockWaiters } from './harness';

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

const update = (user: TestUser, patch: Record<string, unknown>) => user.client.call<Me>('profile.updateMe', patch);
const settings = async (id: ID) =>
  (await api.db<{ visibility: string; share_driver_area: boolean }[]>`select visibility, share_driver_area from app.users where id = ${id}::uuid`)[0];
const share = (user: TestUser) => user.client.call('presence.updateMyLocation', KARRADA, 90, 0);
const nearby = (user: TestUser) => user.client.call<NearbyUser[]>('presence.listNearby', KARRADA, 3000);
const presenceRows = async (id: ID) => api.db`select 1 from app.presence where user_id = ${id}::uuid`;

// --- K1: the privacy settings reach the server ------------------------------------------------

describe('privacy settings (profile.updateMe)', () => {
  it('stores visibility and shareDriverArea, and leaves them alone when the patch does not mention them', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    expect(await settings(sara.id)).toEqual({ visibility: 'visible', share_driver_area: true });

    await update(sara, { visibility: 'anonymous', shareDriverArea: false });
    expect(await settings(sara.id)).toEqual({ visibility: 'anonymous', share_driver_area: false });
    // Another field changes: the settings stay.
    await update(sara, { displayName: 'Sara A' });
    expect(await settings(sara.id)).toEqual({ visibility: 'anonymous', share_driver_area: false });
    // One of the two changes: the other stays.
    await update(sara, { shareDriverArea: true });
    expect(await settings(sara.id)).toEqual({ visibility: 'anonymous', share_driver_area: true });
    await update(sara, { visibility: 'visible' });
    expect(await settings(sara.id)).toEqual({ visibility: 'visible', share_driver_area: true });
    await update(sara, { visibility: 'ghost' });
    expect(await settings(sara.id)).toEqual({ visibility: 'ghost', share_driver_area: true });
  });

  it('refuses values that are not settings (invalid_input) and stores nothing from such a patch', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    for (const bad of [{ visibility: 'invisible' }, { visibility: null }, { visibility: 1 }, { shareDriverArea: 'no' }, { shareDriverArea: null }]) {
      await expectServiceError(update(sara, { displayName: 'Changed', ...bad }), 'invalid_input');
    }
    expect(await settings(sara.id)).toEqual({ visibility: 'visible', share_driver_area: true });
    expect((await sara.client.call<Me>('profile.getMe')).displayName).toBe('Sara Ahmed');
  });

  it('removes the live position at once when someone goes ghost, and keeps them out after that', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    await share(sara);
    expect((await nearby(noor)).length).toBe(1);
    expect(await presenceRows(sara.id)).toHaveLength(1);

    await update(sara, { visibility: 'ghost' });
    expect(await presenceRows(sara.id)).toHaveLength(0);
    expect(await nearby(noor)).toEqual([]);
    // Sharing again while ghost keeps nothing.
    api.clock.advance(10_000);
    await share(sara);
    expect(await presenceRows(sara.id)).toHaveLength(0);
    expect(await nearby(noor)).toEqual([]);

    // Coming back is seen after the next position.
    await update(sara, { visibility: 'visible' });
    api.clock.advance(10_000);
    await share(sara);
    expect((await nearby(noor)).length).toBe(1);
  });

  it('shows anonymous people with the neutral colour and never as a taxi', async () => {
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    await insertDriver(api, ali.id, { verification: 'verified' });
    await api.db`update app.users set avatar_color = '#C8323C' where id = ${ali.id}::uuid`;
    await share(ali);
    expect(await nearby(noor)).toEqual([expect.objectContaining({ kind: 'taxi', avatarColor: '#C8323C' })]);

    await update(ali, { visibility: 'anonymous' });
    api.clock.advance(10_000);
    await share(ali);
    const [seen] = await nearby(noor);
    expect(seen).toMatchObject({ kind: 'driver', avatarColor: carColors.grey });
    expect(JSON.stringify(seen)).not.toContain('#C8323C');
  });

  it('with shareDriverArea off, others see no bases of the driver, and the driver keeps theirs', async () => {
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    await insertDriver(api, ali.id, { bases: [{ kind: 'home', exact: HOME_EXACT, areaName: 'Karrada Dakhil' }] });
    const tripId = await insertTrip(api, ali.id, { from: { baseKind: 'home' } });

    const before = await noor.client.call<DriverProfile>('rides.getDriver', ali.id);
    expect(before.bases).toHaveLength(1);

    await update(ali, { shareDriverArea: false });
    const hidden = await noor.client.call<DriverProfile>('rides.getDriver', ali.id);
    expect(hidden.bases).toEqual([]);
    expect(hidden.userId).toBe(ali.id);
    expect(JSON.stringify(hidden)).not.toContain('Karrada Dakhil');
    // The driver's own views keep everything: their own public profile and the private one with exact points.
    expect((await ali.client.call<DriverProfile>('rides.getDriver', ali.id)).bases).toHaveLength(1);
    const mine = await ali.client.call<{ profile: DriverProfile; privateBases: { exact: unknown }[] } | null>('rides.getMyDriverProfile');
    expect(mine?.profile.bases).toHaveLength(1);
    expect(mine?.privateBases).toEqual([expect.objectContaining({ exact: HOME_EXACT })]);

    // The trips the driver posts keep showing their endpoints, as an area.
    const trip = await noor.client.call<Trip>('rides.getTrip', tripId);
    expect(trip.from).toMatchObject({ label: 'Karrada Dakhil', baseKind: 'home' });

    await update(ali, { shareDriverArea: true });
    expect((await noor.client.call<DriverProfile>('rides.getDriver', ali.id)).bases).toHaveLength(1);
  });
});

// --- P1: blocking a report's author must not reveal who it is ---------------------------------

describe('blocking through a report handle (a mute)', () => {
  const NEAR = offset(KARRADA, 0.0004, 0.0002);

  async function world() {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await insertUser(api, { displayName: 'Ali Hassan', altNames: { ar: 'علي حسن' }, avatarUrl: 'avatar:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' });
    await insertDriver(api, ali.id);
    const reportId = await insertReport(api, ali.id, { location: NEAR });
    return { sara, ali, reportId, handle: `reporter:${reportId}` };
  }
  const listNear = (user: TestUser) => user.client.call<HazardReport[]>('reports.listNear', KARRADA, 2000);
  const mutes = () => api.db<{ user_id: ID; muted_id: ID; via_report_id: ID }[]>`select user_id, muted_id, via_report_id from app.report_mutes`;

  it('stores a mute, not a block, and answers like any other block', async () => {
    const { sara, ali, reportId, handle } = await world();
    expect((await sara.client.call('profile.block', handle)) ?? null).toBeNull();
    expect(await api.db`select 1 from app.user_blocks`).toHaveLength(0);
    expect(await mutes()).toEqual([{ user_id: sara.id, muted_id: ali.id, via_report_id: reportId }]);
    // Again, from a second report of the same person: still one mute.
    const another = await insertReport(api, ali.id, { location: NEAR });
    await sara.client.call('profile.block', `reporter:${another}`);
    expect(await mutes()).toHaveLength(1);
  });

  it('shows the muted reporter in the blocked list as an opaque entry, after the real blocks', async () => {
    const { sara, ali, reportId, handle } = await world();
    const omar = await api.signUp({ name: 'Omar Salim' });
    await sara.client.call('profile.block', handle);
    await sara.client.call('profile.block', omar.id);
    const list = await sara.client.call<PublicProfile[]>('profile.listBlocked');
    expect(list.map((p) => p.id)).toEqual([omar.id, `reporter:${reportId}`]);
    const entry = list[1];
    const [report] = await listNearAs(ali);
    expect(entry).toEqual({
      id: `reporter:${reportId}`,
      displayName: 'Ali H.',
      avatarColor: report.reporter.avatarColor,
      rating: null,
      ratingCount: 0,
      isDriver: false,
      driverVerified: false,
      memberSince: api.clock.iso(),
      languages: [],
      reputation: 0,
    });
    const text = JSON.stringify(entry);
    for (const secret of [ali.id, 'Hassan', 'avatar:', 'علي', ali.phone]) expect(text).not.toContain(secret);
  });

  /** The report as its own reporter sees it (for the colour the muter sees too). */
  async function listNearAs(ali: { id: ID }): Promise<HazardReport[]> {
    const rows = await api.db<{ id: ID }[]>`select id from app.reports where reporter_id = ${ali.id}::uuid order by created_at limit 1`;
    return withContext(api, { viewerId: null }, async (ctx) => {
      const { buildReports } = await import('../src/views');
      return [...(await buildReports(ctx, null, rows.map((r) => r.id))).values()];
    });
  }

  it('hides only that person\'s road reports: profiles, drivers, chats and bookings answer as before', async () => {
    const { sara, ali, reportId, handle } = await world();
    expect((await listNear(sara)).map((r) => r.id)).toEqual([reportId]);
    await sara.client.call('profile.block', handle);
    expect(await listNear(sara)).toEqual([]);
    // The muted person is not hidden anywhere else, so nothing links the report to a person.
    await expect(sara.client.call('profile.getPublicProfile', ali.id)).resolves.toMatchObject({ id: ali.id });
    await expect(sara.client.call('rides.getDriver', ali.id)).resolves.toMatchObject({ userId: ali.id });
    await expect(sara.client.call('chat.openDirectThread', ali.id)).resolves.toMatchObject({ kind: 'direct' });
    const tripId = await insertTrip(api, ali.id);
    await expect(sara.client.call('rides.getTrip', tripId)).resolves.toMatchObject({ id: tripId });
    // And the other way round nothing changed either: Ali still sees Sara.
    await expect(
      withContext(api, { viewerId: ali.id }, async (ctx) => (await ctx.tx`select 1 from app.user_blocks`).length),
    ).resolves.toBe(0);
  });

  it('drops the muted reporter\'s report events for the muter only', async () => {
    const { sara, reportId, handle } = await world();
    const noor = await api.signUp({ name: 'Noor Karim' });
    const ref = { type: 'report.upserted', reportId } as const;
    const eventFor = (viewerId: ID) => withContext(api, { viewerId }, (ctx) => buildEvent(ctx, viewerId, ref));
    expect(await eventFor(sara.id)).toMatchObject({ type: 'report.upserted' });
    await sara.client.call('profile.block', handle);
    expect(await eventFor(sara.id)).toBeNull();
    expect(await eventFor(noor.id)).toMatchObject({ type: 'report.upserted' });
  });

  it('unblocks with the entry\'s own id, even after the report is gone, and with any other report of the person', async () => {
    const { sara, ali, reportId, handle } = await world();
    await sara.client.call('profile.block', handle);
    const [entry] = await sara.client.call<PublicProfile[]>('profile.listBlocked');
    // The report of the entry is removed: its id still takes the mute back.
    await api.db`update app.reports set removed_at = ${api.clock.iso()}::timestamptz, removed_reason = 'moderator' where id = ${reportId}::uuid`;
    await sara.client.call('profile.unblock', entry.id);
    expect(await mutes()).toHaveLength(0);
    expect(await sara.client.call('profile.listBlocked')).toEqual([]);

    // Muted through one report, taken back through another live report of the same person.
    const first = await insertReport(api, ali.id, { location: NEAR });
    const second = await insertReport(api, ali.id, { location: NEAR });
    await sara.client.call('profile.block', `reporter:${first}`);
    expect(await mutes()).toHaveLength(1);
    await sara.client.call('profile.unblock', `reporter:${second}`);
    expect(await mutes()).toHaveLength(0);
    expect((await listNear(sara)).map((r) => r.id).sort()).toEqual([first, second].sort());
  });

  it('answers an unblock the same whether or not the reporter was muted, and refuses handles of reports that never existed', async () => {
    const { sara, reportId } = await world();
    expect((await sara.client.call('profile.unblock', `reporter:${reportId}`)) ?? null).toBeNull();
    await expectServiceError(sara.client.call('profile.unblock', `reporter:${crypto.randomUUID()}`), 'not_found');
    await expectServiceError(sara.client.call('profile.unblock', 'reporter:nonsense'), 'not_found');
  });

  it('refuses to mute yourself and drops a muted reporter who is gone from the list', async () => {
    const { sara, ali, handle } = await world();
    const mine = await sara.client.call<HazardReport>('reports.create', { type: 'hazard', subtype: 'hazard_pothole', location: NEAR });
    await expectServiceError(sara.client.call('profile.block', `reporter:${mine.id}`), 'invalid_input');
    await sara.client.call('profile.block', handle);
    await api.db`update app.users set deleted_at = ${api.clock.iso()}::timestamptz, display_name = '' where id = ${ali.id}::uuid`;
    // A mute of a person who deleted their account has nothing left to show ("Deleted user" entries are noise).
    expect(await sara.client.call('profile.listBlocked')).toEqual([]);
  });

  it('counts block and unblock together: 30 an hour, whatever they name', async () => {
    const { sara, handle } = await world();
    const people = [] as string[];
    for (let i = 0; i < 4; i += 1) people.push((await insertUser(api)).id);
    for (let i = 0; i < 15; i += 1) {
      await sara.client.call('profile.block', people[i % 4]);
      await sara.client.call('profile.unblock', i % 2 === 0 ? people[i % 4] : handle);
    }
    const limited = await expectServiceError(sara.client.call('profile.block', people[0]), 'rate_limited');
    expect(limited.retryAfterS).toBeGreaterThan(0);
    await expectServiceError(sara.client.call('profile.unblock', people[0]), 'rate_limited');
    // Someone else has their own count, and an hour later it starts again.
    const noor = await api.signUp({ name: 'Noor Karim' });
    await noor.client.call('profile.block', people[0]);
    api.clock.advance(3_600_000);
    await sara.client.call('profile.block', people[0]);
  });
});

// --- P2: riders shown to outsiders ------------------------------------------------------------

describe('riders of a trip as people not on it see them', () => {
  async function world() {
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, ali.id, { bases: [{ kind: 'home', exact: HOME_EXACT }] });
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await api.db`update app.users set avatar_url = 'avatar:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' where id = ${sara.id}::uuid`;
    const stranger = await api.signUp({ name: 'Noor Karim' });
    const tripId = await insertTrip(api, ali.id, { from: { baseKind: 'home' }, seatsTotal: 4 });
    const bookingId = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    return { ali, sara, stranger, tripId, bookingId };
  }

  it('shows an outsider first names under opaque ids and no photo, and the people on the trip the real profiles', async () => {
    const { ali, sara, stranger, tripId, bookingId } = await world();
    const seen = await stranger.client.call<Trip>('rides.getTrip', tripId);
    expect(seen.riders).toEqual([
      expect.objectContaining({ id: `rider:${bookingId}`, displayName: 'Sara', rating: null, languages: [], reputation: 0 }),
    ]);
    expect(seen.riders?.[0]?.avatarUrl).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain(sara.id);
    expect(JSON.stringify(seen)).not.toContain('Ahmed');
    expect(JSON.stringify(seen)).not.toContain('avatarUrl');

    for (const insider of [ali, sara]) {
      const trip = await insider.client.call<Trip>('rides.getTrip', tripId);
      expect(trip.riders).toEqual([expect.objectContaining({ id: sara.id, displayName: 'Sara Ahmed' })]);
      expect(trip.riders?.[0]?.avatarUrl).toContain('/v1/avatars/');
    }
    // A rider whose request is still open is not on the trip either.
    const waiting = await api.signUp({ name: 'Waiting Rider' });
    await insertBooking(api, tripId, waiting.id);
    const asWaiting = await waiting.client.call<Trip>('rides.getTrip', tripId);
    expect(asWaiting.riders).toEqual([expect.objectContaining({ id: `rider:${bookingId}` })]);
  });

  it('gives an outsider no way to look the rider up or start a chat with them', async () => {
    const { stranger, tripId, bookingId } = await world();
    const handle = `rider:${bookingId}`;
    const [rider] = (await stranger.client.call<Trip>('rides.getTrip', tripId)).riders ?? [];
    expect(rider.id).toBe(handle);
    await expectServiceError(stranger.client.call('profile.getPublicProfile', handle), 'not_found');
    await expectServiceError(stranger.client.call('chat.openDirectThread', handle), 'not_found');
    await expectServiceError(stranger.client.call('profile.block', handle), 'not_found');
    await expectServiceError(stranger.client.call('profile.reportUser', handle, 'other'), 'not_found');
    expect(await api.db`select 1 from app.threads`).toHaveLength(0);
  });

  it('applies to the driver search and to trip events too', async () => {
    const { sara, ali, stranger, tripId } = await world();
    const found = await stranger.client.call<DriverSummary[]>('rides.listNearbyDrivers', { center: BAGHDAD, radiusM: 15_000 });
    const summary = found.find((s) => s.driver.userId === ali.id);
    expect(summary?.nextTrips[0]?.riders?.map((r) => r.id)).toEqual([expect.stringMatching(/^rider:/)]);
    expect(JSON.stringify(found)).not.toContain(sara.id);

    const event = await withContext(api, { viewerId: stranger.id }, (ctx) => buildEvent(ctx, stranger.id, { type: 'trip.upserted', tripId }));
    if (event?.type !== 'trip.upserted') throw new Error('expected a trip event');
    expect(JSON.stringify(event)).not.toContain(sara.id);
  });
});

// --- P3: a block settles the open requests between the two ------------------------------------

describe('blocking someone with open booking requests', () => {
  async function world() {
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await insertDriver(api, ali.id);
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    const tripId = await insertTrip(api, ali.id, { seatsTotal: 4 });
    return { ali, sara, noor, tripId };
  }
  const bookingOf = async (id: ID) =>
    (await api.db<{ status: BookingStatus; cancelled_by: string | null }[]>`select status, cancelled_by from app.bookings where id = ${id}::uuid`)[0];

  it('declines the requests of a rider the driver blocks', async () => {
    const { ali, sara, noor, tripId } = await world();
    const second = await insertTrip(api, ali.id, { departureTime: '10:00' });
    const mine = await insertBooking(api, tripId, sara.id);
    const onSecond = await insertBooking(api, second, sara.id);
    const others = await insertBooking(api, tripId, noor.id);
    await takeEvents(api);

    await ali.client.call('profile.block', sara.id);
    expect(await bookingOf(mine)).toEqual({ status: 'declined', cancelled_by: null });
    expect(await bookingOf(onSecond)).toEqual({ status: 'declined', cancelled_by: null });
    // Somebody else's request is none of it.
    expect(await bookingOf(others)).toEqual({ status: 'requested', cancelled_by: null });
    // The rider is told, as for any decline (the booking event reaches the rider's poll as it is built per reader).
    const refs = (await readEvents(api, sara.id)).map((e) => e.ref);
    expect(refs).toContainEqual({ type: 'booking.upserted', bookingId: mine });
    // Blocking again is fine and changes nothing.
    await ali.client.call('profile.block', sara.id);
    expect(await bookingOf(mine)).toEqual({ status: 'declined', cancelled_by: null });
  });

  it('cancels, as the rider, the requests of a rider who blocks the driver', async () => {
    const { ali, sara, tripId } = await world();
    const otherTrip = await insertTrip(api, ali.id, { departureTime: '12:00' });
    const a = await insertBooking(api, tripId, sara.id);
    const b = await insertBooking(api, otherTrip, sara.id);
    await sara.client.call('profile.block', ali.id);
    expect(await bookingOf(a)).toEqual({ status: 'cancelled', cancelled_by: 'rider' });
    expect(await bookingOf(b)).toEqual({ status: 'cancelled', cancelled_by: 'rider' });
  });

  it('leaves confirmed bookings and finished ones as they are', async () => {
    const { ali, sara, tripId } = await world();
    const confirmed = await insertBooking(api, tripId, sara.id, { status: 'confirmed' });
    const declined = await insertBooking(api, tripId, sara.id, { status: 'declined' });
    const open = await insertBooking(api, await insertTrip(api, ali.id, { departureTime: '13:00' }), sara.id);
    await ali.client.call('profile.block', sara.id);
    expect(await bookingOf(confirmed)).toEqual({ status: 'confirmed', cancelled_by: null });
    expect(await bookingOf(declined)).toEqual({ status: 'declined', cancelled_by: null });
    expect(await bookingOf(open)).toEqual({ status: 'declined', cancelled_by: null });
    // Same when the rider blocks the driver.
    const confirmed2 = await insertBooking(api, await insertTrip(api, ali.id, { departureTime: '14:00' }), sara.id, { status: 'confirmed' });
    await sara.client.call('profile.block', ali.id);
    expect(await bookingOf(confirmed2)).toEqual({ status: 'confirmed', cancelled_by: null });
  });

  it('settles only what is still requested once the trip is locked: a booking the driver just confirmed stays', async () => {
    const { ali, sara, tripId } = await world();
    const booking = await insertBooking(api, tripId, sara.id);
    const held = await api.db.reserve();
    let blocking: Promise<unknown> | undefined;
    try {
      // The driver is accepting the request: the trip row is theirs until the answer commits.
      await held`begin`;
      await held`select id from app.trips where id = ${tripId}::uuid for update`;
      blocking = sara.client.call('profile.block', ali.id);
      blocking.catch(() => undefined);
      // The block has read the booking as 'requested' and waits for the trip.
      await waitForLockWaiters(api.db, 1);
      await held`update app.bookings set status = 'confirmed', confirmed_at = ${api.clock.iso()}::timestamptz where id = ${booking}::uuid`;
      await held`commit`;
    } finally {
      held.release();
    }
    await blocking;
    expect(await bookingOf(booking)).toEqual({ status: 'confirmed', cancelled_by: null });
    // The block itself was made.
    expect(await api.db`select 1 from app.user_blocks where blocker_id = ${sara.id}::uuid and blocked_id = ${ali.id}::uuid`).toHaveLength(1);
  });

  /** Holds the pair lock the way a request or block in flight does (same key as `lockPair`). */
  async function holdPair(a: ID, b: ID) {
    const [low, high] = [a, b].sort();
    const held = await api.db.reserve();
    await held`begin`;
    await held`select pg_advisory_xact_lock(hashtextextended(${`pair:${low}:${high}`}, 0))`;
    return held;
  }

  it('a booking request waits for a block in progress and then sees it', async () => {
    const { ali, sara, tripId } = await world();
    const held = await holdPair(ali.id, sara.id);
    let asking: Promise<unknown> | undefined;
    try {
      asking = sara.client.call('rides.requestBooking', {
        tripId,
        seats: 1,
        pickup: { label: 'Near the pharmacy', location: { latitude: 33.3121, longitude: 44.4302 } },
      });
      asking.catch(() => undefined);
      await waitForLockWaiters(api.db, 1);
      // The driver's block commits while the request waits.
      await held`insert into app.user_blocks (blocker_id, blocked_id, created_at) values (${ali.id}::uuid, ${sara.id}::uuid, ${api.clock.iso()}::timestamptz)`;
      await held`commit`;
    } finally {
      held.release();
    }
    // Looks like a trip that does not exist, and no request is left next to the block.
    await expectServiceError(asking, 'not_found');
    expect(await api.db`select 1 from app.bookings`).toHaveLength(0);
  });

  it('a block waits for a booking request in progress and then settles it', async () => {
    const { ali, sara, tripId } = await world();
    const held = await holdPair(ali.id, sara.id);
    let blocking: Promise<unknown> | undefined;
    try {
      blocking = ali.client.call('profile.block', sara.id);
      blocking.catch(() => undefined);
      await waitForLockWaiters(api.db, 1);
      // The rider's request passed its block check and commits now: the block has not read the bookings yet.
      await insertBooking(api, tripId, sara.id);
      await held`commit`;
    } finally {
      held.release();
    }
    await blocking;
    expect(await api.db<{ status: string }[]>`select status from app.bookings`).toEqual([{ status: 'declined' }]);
  });

  it('does not touch bookings when the block is only a mute through a report handle', async () => {
    const { ali, sara, tripId } = await world();
    const request = await insertBooking(api, tripId, sara.id);
    const reportId = await insertReport(api, sara.id);
    await ali.client.call('profile.block', `reporter:${reportId}`);
    expect(await bookingOf(request)).toEqual({ status: 'requested', cancelled_by: null });
  });
});
