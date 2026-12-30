/**
 * Optimistic answers to booking requests (plan F2 Step 8): accepting confirms the request and takes its
 * seats at once, rolls back exactly when the server refuses (`seats_unavailable`), and keeps the server's
 * copy when it agrees.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as servicesModule from '@/services';
import { useSessionStore } from '@/stores/session-store';
import { setLogSink } from '@/utils/logger';

import { isServiceError, ServiceError } from '../contracts';
import type { MockBackend } from '../mock';
import { SEED_IDS } from '../mock/seed-ids';
import { BAGHDAD } from '../mock/test-helpers';
import type { Booking, BookingWithContext } from '../types';
import { clearTestClients, queryWrapper } from './testing';
import { useRespondToBooking, useTripBookings } from './use-driver';

jest.mock('@/services', () => {
  const helpers = jest.requireActual<typeof import('@/services/mock/test-helpers')>('@/services/mock/test-helpers');
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  const backend = helpers.testBackend();
  return { ...contracts, services: backend.services, testBackend: backend };
});

const backend = (servicesModule as unknown as { testBackend: MockBackend }).testBackend;
const { services } = backend;

/** My trip tomorrow morning, and Hawre's request for one seat on it. */
const TRIP = SEED_IDS.myDriver.tomorrowMorning;
const REQUEST = SEED_IDS.myDriver.requests[0];
/** Maryam's request for my trip tomorrow evening. */
const EVENING_REQUEST = SEED_IDS.myDriver.requests[1];

beforeAll(async () => {
  setLogSink(() => {});
  await services.demo?.ensureSeeded?.(BAGHDAD);
  const session = await services.demo?.signInDemoUser?.({ driver: true });
  if (!session) throw new Error('signInDemoUser is missing');
  useSessionStore.setState({ status: 'signedIn', userId: session.userId });
});

afterAll(() => {
  backend.dispose();
  setLogSink(null);
});

afterEach(() => {
  jest.restoreAllMocks();
  clearTestClients();
});

const request = (list: BookingWithContext[] | undefined) => list?.find((b) => b.booking.id === REQUEST);

async function renderRequests() {
  const { wrapper } = queryWrapper();
  const hook = await renderHook(() => ({ bookings: useTripBookings(TRIP), respond: useRespondToBooking() }), { wrapper });
  await waitFor(() => expect(request(hook.result.current.bookings.data)).toBeDefined());
  return hook;
}

describe('useRespondToBooking', () => {
  it('confirms at once and rolls back when the seats are gone', async () => {
    const { result, unmount } = await renderRequests();
    const before = request(result.current.bookings.data);
    if (!before) throw new Error('No request to answer');
    expect(before.booking.status).toBe('requested');

    let refuse: (error: unknown) => void = () => {};
    jest
      .spyOn(services.rides, 'respondToBooking')
      .mockImplementation(() => new Promise<Booking>((_resolve, reject) => (refuse = reject)));

    await act(async () => {
      result.current.respond.mutate({ bookingId: REQUEST, accept: true });
    });
    await waitFor(() => expect(request(result.current.bookings.data)?.booking.status).toBe('confirmed'));
    expect(request(result.current.bookings.data)?.trip.seatsBooked).toBe(before.trip.seatsBooked + before.booking.seats);

    await act(async () => {
      refuse(new ServiceError('seats_unavailable', 'The trip is full'));
    });
    await waitFor(() => expect(result.current.respond.isError).toBe(true));
    expect(request(result.current.bookings.data)).toEqual(before);
    const error = result.current.respond.error;
    expect(isServiceError(error) && error.code).toBe('seats_unavailable');
    await unmount();
  });

  it("leaves other trips alone: a trip's first load still finishes while I answer", async () => {
    const { wrapper } = queryWrapper();
    const list = services.rides.listTripBookings;
    let arrive: () => void = () => {};
    jest.spyOn(services.rides, 'listTripBookings').mockImplementationOnce(
      (tripId: string) =>
        new Promise<BookingWithContext[]>((resolve, reject) => {
          arrive = () => void list(tripId).then(resolve, reject);
        }),
    );
    const hook = await renderHook(() => ({ morning: useTripBookings(TRIP), respond: useRespondToBooking() }), { wrapper });
    expect(hook.result.current.morning.isLoading).toBe(true);

    await act(async () => {
      hook.result.current.respond.mutate({ bookingId: EVENING_REQUEST, accept: false });
    });
    await waitFor(() => expect(hook.result.current.respond.isSuccess).toBe(true));
    await act(async () => arrive());
    await waitFor(() => expect(request(hook.result.current.morning.data)).toBeDefined());
    await hook.unmount();
  });

  it('keeps the server copy when the server agrees', async () => {
    const { result, unmount } = await renderRequests();
    await act(async () => {
      result.current.respond.mutate({ bookingId: REQUEST, accept: true });
    });
    await waitFor(() => expect(result.current.respond.isSuccess).toBe(true));
    await waitFor(() => expect(request(result.current.bookings.data)?.booking.status).toBe('confirmed'));
    const { booking } = await services.rides.getBooking(REQUEST);
    expect(booking.status).toBe('confirmed');
    await unmount();
  });
});
