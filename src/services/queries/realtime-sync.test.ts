/**
 * Realtime events patch the query cache (plan F2 Step 8), and ride reminders follow my confirmed
 * bookings: scheduled when one is confirmed, moved with its trip, cancelled when it ends.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { i18n } from '@/i18n';
import * as servicesModule from '@/services';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { setLogSink } from '@/utils/logger';

import type { MockBackend } from '../mock';
import { cancelBookingRecord, confirmBooking } from '../mock/ops';
import { BAGHDAD, ERBIL } from '../mock/test-helpers';
import * as notifications from '../notifications';
import type {
  BookingWithContext,
  ChatMessage,
  ChatThread,
  HazardReport,
  ID,
  LiveTripState,
  NearbyUser,
  TrafficSegment,
} from '../types';
import type { MessagePages } from './cache';
import { qk } from './query-keys';
import { createEventSync, type EventSync, useRealtimeSync } from './realtime-sync';
import { clearTestClients, createTestClient, queryWrapper } from './testing';
import { useTypingStore } from './typing';
import { useBooking, useMyBookings } from './use-rides';

jest.mock('@/services', () => {
  const helpers = jest.requireActual<typeof import('@/services/mock/test-helpers')>('@/services/mock/test-helpers');
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  const backend = helpers.testBackend();
  return { ...contracts, services: backend.services, testBackend: backend };
});

jest.mock('../notifications', () => ({
  notificationsSupported: jest.fn(() => true),
  scheduleRideReminders: jest.fn(async () => 2),
  cancelRideReminders: jest.fn(async () => undefined),
  cancelAllRideReminders: jest.fn(async () => undefined),
}));

const reminders = jest.mocked(notifications);
const backend = (servicesModule as unknown as { testBackend: MockBackend }).testBackend;
const { services } = backend;

const NOW = Date.now();
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const MIN = 60_000;

let me: ID;
let myBookings: BookingWithContext[];
let confirmed: BookingWithContext;
let requested: BookingWithContext;

beforeAll(async () => {
  setLogSink(() => {});
  await services.demo?.ensureSeeded?.(BAGHDAD);
  const session = await services.demo?.signInDemoUser?.();
  if (!session) throw new Error('signInDemoUser is missing');
  me = session.userId;
  myBookings = await services.rides.listMyBookings();
  const find = (status: string) => {
    const found = myBookings.find((b) => b.booking.status === status);
    if (!found) throw new Error(`The seed has no ${status} booking for me`);
    return found;
  };
  confirmed = find('confirmed');
  requested = find('requested');
});

afterAll(() => {
  backend.dispose();
  setLogSink(null);
});

const syncs: EventSync[] = [];

afterEach(() => {
  for (const sync of syncs.splice(0)) sync.dispose();
  useTypingStore.getState().clear();
  clearTestClients();
  jest.clearAllMocks();
});

function setup(opts: { reminders?: boolean } = {}) {
  const client = createTestClient();
  const sync = createEventSync(client, {
    myId: () => me,
    remindersOn: () => opts.reminders ?? true,
    invalidateDelayMs: 0,
  });
  syncs.push(sync);
  return { client, sync };
}

function report(id: ID, overrides: Partial<HazardReport> = {}): HazardReport {
  return {
    id,
    type: 'police',
    location: BAGHDAD,
    createdAt: iso(-MIN),
    expiresAt: iso(30 * MIN),
    reporter: { id: 'someone', alias: 'Scout 12', reputation: 40, avatarColor: 'saffron' },
    stillThereCount: 0,
    notThereCount: 0,
    thanksCount: 0,
    ...overrides,
  };
}

function message(id: ID, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return { id, threadId: 't1', senderId: 'u-2', kind: 'text', text: 'Hello', createdAt: iso(0), status: 'sent', ...overrides };
}

function thread(id: ID, updatedAt: string, overrides: Partial<ChatThread> = {}): ChatThread {
  return {
    id,
    kind: 'direct',
    participants: [],
    unreadCount: 0,
    updatedAt,
    lastMessage: message(`${id}-last`, { threadId: id, createdAt: updatedAt }),
    ...overrides,
  };
}

const messagesOf = (data: MessagePages | undefined) => (data ? [...data.pages].reverse().flat() : []);
const ids = (list: { id: ID }[] | undefined) => list?.map((x) => x.id);

describe('createEventSync: reports, traffic and presence', () => {
  it('adds a new report to the cached lists whose area holds it, and nowhere else', () => {
    const { client, sync } = setup();
    client.setQueryData(qk.reportsNear(BAGHDAD, 5000), []);
    client.setQueryData(qk.reportsNear(ERBIL, 5000), []);

    sync.handle({ type: 'report.upserted', report: report('r1') });

    expect(ids(client.getQueryData(qk.reportsNear(BAGHDAD, 5000)))).toEqual(['r1']);
    expect(client.getQueryData(qk.reportsNear(ERBIL, 5000))).toEqual([]);
  });

  it('replaces a cached report in place, and drops it once expired or voted away', () => {
    const { client, sync } = setup();
    const key = qk.reportsNear(BAGHDAD, 5000);
    client.setQueryData(key, [report('r1'), report('r2'), report('r3')]);

    sync.handle({ type: 'report.upserted', report: report('r2', { stillThereCount: 2 }) });
    expect(ids(client.getQueryData(key))).toEqual(['r1', 'r2', 'r3']);
    expect(client.getQueryData<HazardReport[]>(key)?.[1].stillThereCount).toBe(2);

    sync.handle({ type: 'report.upserted', report: report('r1', { expiresAt: iso(-1000) }) });
    expect(ids(client.getQueryData(key))).toEqual(['r2', 'r3']);

    // Removed at notThere ≥ stillThere + 3.
    sync.handle({ type: 'report.upserted', report: report('r3', { notThereCount: 3 }) });
    expect(ids(client.getQueryData(key))).toEqual(['r2']);

    sync.handle({ type: 'report.removed', reportId: 'r2' });
    expect(client.getQueryData(key)).toEqual([]);
  });

  it('replaces each cached traffic and presence area with what lies inside it', () => {
    const { client, sync } = setup();
    client.setQueryData(qk.trafficNear(BAGHDAD, 5000), []);
    client.setQueryData(qk.trafficNear(ERBIL, 5000), []);
    client.setQueryData(qk.nearbyUsers(BAGHDAD, 3000), []);

    const jam: TrafficSegment = {
      id: 'jam1',
      severity: 'heavy',
      geometry: [BAGHDAD, { latitude: 33.335, longitude: 44.43 }],
      updatedAt: iso(0),
    };
    sync.handle({ type: 'traffic.updated', segments: [jam] });
    expect(ids(client.getQueryData(qk.trafficNear(BAGHDAD, 5000)))).toEqual(['jam1']);
    expect(client.getQueryData(qk.trafficNear(ERBIL, 5000))).toEqual([]);

    const user = (id: ID, latitude: number, longitude: number): NearbyUser => ({
      id,
      location: { latitude, longitude },
      kind: 'driver',
      avatarColor: 'lapis',
      lastSeenAt: iso(0),
    });
    sync.handle({ type: 'presence.updated', users: [user('n1', 33.33, 44.42), user('n2', 36.19, 44.01)] });
    expect(ids(client.getQueryData(qk.nearbyUsers(BAGHDAD, 3000)))).toEqual(['n1']);
  });
});

describe('createEventSync: chat', () => {
  it("swaps my optimistic message for the server's copy (same clientId), once", () => {
    const { client, sync } = setup();
    const sending = message('local:c1', { senderId: me, clientId: 'c1', status: 'sending', createdAt: iso(1000) });
    client.setQueryData<MessagePages>(qk.messages('t1'), { pages: [[message('m1'), sending]], pageParams: [undefined] });

    const saved = message('m2', { senderId: me, clientId: 'c1', status: 'sent', createdAt: iso(1200) });
    sync.handle({ type: 'message.upserted', message: saved });
    sync.handle({ type: 'message.upserted', message: saved });

    const list = messagesOf(client.getQueryData(qk.messages('t1')));
    expect(ids(list)).toEqual(['m1', 'm2']);
    expect(list[1].status).toBe('sent');
  });

  it('appends a new message from someone else and turns off their typing indicator', () => {
    const { client, sync } = setup();
    client.setQueryData<MessagePages>(qk.messages('t1'), { pages: [[message('m1')]], pageParams: [undefined] });
    useTypingStore.getState().setTyping('t1', 'u-2', true);

    sync.handle({ type: 'message.upserted', message: message('m3', { createdAt: iso(5000) }) });

    expect(ids(messagesOf(client.getQueryData(qk.messages('t1'))))).toEqual(['m1', 'm3']);
    expect(useTypingStore.getState().byThread.t1).toBeUndefined();
  });

  it('adds a message that arrives while the chat is loading, once it has loaded', async () => {
    const { client, sync } = setup();
    let arrive: (page: ChatMessage[]) => void = () => {};
    const loading = client.fetchInfiniteQuery({
      queryKey: qk.messages('t1'),
      queryFn: () => new Promise<ChatMessage[]>((resolve) => (arrive = resolve)),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: () => undefined,
    });

    sync.handle({ type: 'message.upserted', message: message('m2', { createdAt: iso(5000) }) });
    // The page was read before the message was sent.
    arrive([message('m1')]);
    await loading;
    await waitFor(() => expect(ids(messagesOf(client.getQueryData(qk.messages('t1'))))).toEqual(['m1', 'm2']));
  });

  it('leaves chats that are not cached alone (they load fresh when opened)', () => {
    const { client, sync } = setup();
    sync.handle({ type: 'message.upserted', message: message('m9', { threadId: 'elsewhere' }) });
    expect(client.getQueryData(qk.messages('elsewhere'))).toBeUndefined();
  });

  it('tracks who is typing in a chat, but never me', () => {
    const { sync } = setup();
    sync.handle({ type: 'typing', threadId: 't1', userId: 'u-2', isTyping: true });
    sync.handle({ type: 'typing', threadId: 't1', userId: me, isTyping: true });
    expect(useTypingStore.getState().byThread.t1).toEqual(['u-2']);

    sync.handle({ type: 'typing', threadId: 't1', userId: 'u-2', isTyping: false });
    expect(useTypingStore.getState().byThread.t1).toBeUndefined();
  });

  it('keeps the inbox sorted by latest activity and hides chats that should not be listed', () => {
    const { client, sync } = setup();
    client.setQueryData(qk.threads(), [thread('ta', iso(-10 * MIN)), thread('tb', iso(-20 * MIN))]);

    sync.handle({ type: 'thread.upserted', thread: thread('tb', iso(0), { unreadCount: 1 }) });
    expect(ids(client.getQueryData(qk.threads()))).toEqual(['tb', 'ta']);

    // A new direct chat with no message yet is not listed; a chat with someone I blocked disappears.
    sync.handle({ type: 'thread.upserted', thread: thread('tc', iso(MIN), { lastMessage: undefined }) });
    sync.handle({ type: 'thread.upserted', thread: thread('ta', iso(2 * MIN), { blockedByMe: true }) });
    expect(ids(client.getQueryData(qk.threads()))).toEqual(['tb']);
  });
});

describe('createEventSync: bookings, trips and reminders', () => {
  it('applies a booking change to every cached copy', () => {
    const { client, sync } = setup();
    client.setQueryData(qk.myBookings(), myBookings);
    client.setQueryData(qk.booking(requested.booking.id), requested);

    sync.handle({ type: 'booking.upserted', booking: { ...requested.booking, status: 'declined' } });

    const inList = client.getQueryData<BookingWithContext[]>(qk.myBookings())?.find((b) => b.booking.id === requested.booking.id);
    expect(inList?.booking.status).toBe('declined');
    expect(client.getQueryData<BookingWithContext>(qk.booking(requested.booking.id))?.booking.status).toBe('declined');
  });

  it('schedules ride reminders when my booking is confirmed, with the fresh booking', async () => {
    const { sync } = setup();
    sync.handle({ type: 'booking.upserted', booking: confirmed.booking });

    await waitFor(() => expect(reminders.scheduleRideReminders).toHaveBeenCalledTimes(1));
    const [ctx] = reminders.scheduleRideReminders.mock.calls[0];
    expect(ctx.booking.id).toBe(confirmed.booking.id);
    expect(ctx.trip.id).toBe(confirmed.trip.id);
    expect(ctx.driver.profile.id).toBe(confirmed.driver.profile.id);
  });

  it('schedules nothing while ride reminders are switched off', async () => {
    const { sync } = setup({ reminders: false });
    sync.handle({ type: 'booking.upserted', booking: confirmed.booking });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(reminders.scheduleRideReminders).not.toHaveBeenCalled();
  });

  it('cancels the reminders when my booking is cancelled or declined, and ignores other riders', () => {
    const { sync } = setup();
    sync.handle({ type: 'booking.upserted', booking: { ...confirmed.booking, status: 'cancelled' } });
    sync.handle({ type: 'booking.upserted', booking: { ...requested.booking, status: 'declined' } });
    expect(reminders.cancelRideReminders.mock.calls).toEqual([[confirmed.booking.id], [requested.booking.id]]);

    sync.handle({ type: 'booking.upserted', booking: { ...confirmed.booking, id: 'b-other', riderId: 'someone-else' } });
    sync.handle({
      type: 'booking.upserted',
      booking: { ...confirmed.booking, id: 'b-other', riderId: 'someone-else', status: 'cancelled' },
    });
    expect(reminders.cancelRideReminders).toHaveBeenCalledTimes(2);
    expect(reminders.scheduleRideReminders).not.toHaveBeenCalled();
  });

  it('refetches my bookings when a booking of mine arrives that the cache does not have', async () => {
    const { client, sync } = setup();
    client.setQueryData(qk.myBookings(), []);
    sync.handle({ type: 'booking.upserted', booking: { ...requested.booking, id: 'b-new' } });
    await waitFor(() => expect(client.getQueryState(qk.myBookings())?.isInvalidated).toBe(true));
  });

  it('moves my reminders with a confirmed trip whose time changed', async () => {
    const { client, sync } = setup();
    client.setQueryData(qk.myBookings(), myBookings);

    sync.handle({ type: 'trip.upserted', trip: { ...confirmed.trip, departureTime: '08:15' } });

    const cached = client.getQueryData<BookingWithContext[]>(qk.myBookings())?.find((b) => b.booking.id === confirmed.booking.id);
    expect(cached?.trip.departureTime).toBe('08:15');
    await waitFor(() => expect(reminders.scheduleRideReminders).toHaveBeenCalledTimes(1));
    expect(reminders.scheduleRideReminders.mock.calls[0][0].trip.departureTime).toBe('08:15');
  });

  it("refetches a booking whose status changed: the driver's plate shows once confirmed, and hides after a cancellation", async () => {
    useSessionStore.setState({ status: 'signedIn', userId: me });
    const { client, wrapper } = queryWrapper();
    const sync = createEventSync(client, { myId: () => me, remindersOn: () => false, invalidateDelayMs: 0 });
    syncs.push(sync);
    const stop = services.realtime.subscribe(sync.handle);
    const id = requested.booking.id;
    const { result, unmount } = await renderHook(() => ({ one: useBooking(id), mine: useMyBookings() }), { wrapper });
    const plates = () => [
      result.current.one.data?.driver.vehicle.plate,
      result.current.mine.data?.find((b) => b.booking.id === id)?.driver.vehicle.plate,
    ];
    await waitFor(() => expect(result.current.one.data && result.current.mine.data).toBeTruthy());
    expect(plates()).toEqual([undefined, undefined]);

    // The driver accepts on the server: the event carries only the booking, the rest is refetched.
    const record = backend.ctx.db.bookings[id];
    await act(async () => confirmBooking(backend.ctx, record));
    await waitFor(() => expect(plates()).toEqual([expect.any(String), expect.any(String)]));
    expect(result.current.one.data?.trip.groupThreadId).toBeDefined();

    await act(async () => cancelBookingRecord(backend.ctx, record, 'driver'));
    await waitFor(() => expect(plates()).toEqual([undefined, undefined]));
    expect(result.current.one.data?.booking.status).toBe('cancelled');
    stop();
    await unmount();
  });

  it('stores my profile and live trip updates as they come', async () => {
    const { client, sync } = setup();
    const meNow = await services.profile.getMe();
    sync.handle({ type: 'me.updated', me: { ...meNow, reputation: meNow.reputation + 5 } });
    expect(client.getQueryData<typeof meNow>(qk.me())?.reputation).toBe(meNow.reputation + 5);

    const live: LiveTripState = { tripId: 'trip-1', phase: 'driver_en_route', etaToPickupS: 420, updatedAt: iso(0) };
    sync.handle({ type: 'live.updated', state: live });
    expect(client.getQueryData(qk.liveTrip('trip-1'))).toEqual(live);
  });
});

describe('useRealtimeSync', () => {
  beforeEach(() => {
    useSessionStore.setState({ status: 'signedIn', userId: me });
    useSettingsStore.getState().setNotifications({ rideReminders: true });
  });

  it("patches the cache from the backend's events while mounted", async () => {
    const { client, wrapper } = queryWrapper();
    const key = qk.reportsNear(BAGHDAD, 5000);
    client.setQueryData(key, []);
    const { unmount } = await renderHook(() => useRealtimeSync(), { wrapper });

    await act(async () => backend.ctx.emit({ type: 'report.upserted', report: report('live-1') }));
    expect(ids(client.getQueryData(key))).toEqual(['live-1']);

    await unmount();
    await act(async () => backend.ctx.emit({ type: 'report.upserted', report: report('live-2') }));
    expect(ids(client.getQueryData(key))).toEqual(['live-1']);
  });

  it('schedules reminders for my confirmed bookings, and cancels them all when switched off', async () => {
    const { wrapper } = queryWrapper();
    const { unmount } = await renderHook(() => useRealtimeSync(), { wrapper });

    await waitFor(() => expect(reminders.scheduleRideReminders).toHaveBeenCalled());
    const scheduled = reminders.scheduleRideReminders.mock.calls.map(([ctx]) => ctx.booking.id);
    expect(scheduled).toContain(confirmed.booking.id);
    expect(scheduled).not.toContain(requested.booking.id);

    await act(async () => useSettingsStore.getState().setNotifications({ rideReminders: false }));
    await waitFor(() => expect(reminders.cancelAllRideReminders).toHaveBeenCalled());
    await unmount();
  });

  it("drops the previous user's data on sign-out, but keeps routes and places", async () => {
    const { client, wrapper } = queryWrapper();
    const meNow = await services.profile.getMe();
    client.setQueryData(qk.me(), meNow);
    const routeKey = qk.routes({ origin: BAGHDAD, destination: ERBIL });
    client.setQueryData(routeKey, []);
    useTypingStore.getState().setTyping('t1', 'u-2', true);
    const { unmount } = await renderHook(() => useRealtimeSync(), { wrapper });

    await act(async () => useSessionStore.getState().setSignedOut());

    expect(client.getQueryData(qk.me())).toBeUndefined();
    expect(client.getQueryData(routeKey)).toEqual([]);
    expect(useTypingStore.getState().byThread).toEqual({});
    await waitFor(() => expect(reminders.cancelAllRideReminders).toHaveBeenCalled());
    await unmount();
  });

  it('refetches server texts after a language change', async () => {
    const { client, wrapper } = queryWrapper();
    client.setQueryData(qk.threads(), []);
    const routeKey = qk.routes({ origin: BAGHDAD, destination: ERBIL });
    client.setQueryData(routeKey, []);
    const { unmount } = await renderHook(() => useRealtimeSync(), { wrapper });

    await act(async () => {
      await i18n.changeLanguage('ar');
    });
    expect(client.getQueryState(qk.threads())?.isInvalidated).toBe(true);
    expect(client.getQueryState(routeKey)?.isInvalidated).toBe(false);

    await act(async () => {
      await i18n.changeLanguage('en');
    });
    await unmount();
  });
});
