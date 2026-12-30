/** Rider side of "book a driver for tomorrow": driver search, trips, my bookings. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { services } from '@/services';

import type { Booking, BookingRequestInput, ID, NearbyDriversQuery } from '../types';
import { applyBooking } from './cache';
import { cellCenter, qk } from './query-keys';
import { useSignedIn } from './session';

/** Drivers whose home/work area is near `query.center` (null = disabled). The centre is snapped to a 200 m cell. */
export function useNearbyDrivers(query: NearbyDriversQuery | null) {
  const q = query ? { ...query, center: cellCenter(query.center) } : null;
  return useQuery({
    queryKey: q ? qk.nearbyDrivers(q) : [...qk.drivers(), 'near', 'off'],
    queryFn: () => services.rides.listNearbyDrivers(q as NearbyDriversQuery),
    enabled: !!q,
  });
}

/** A driver's public profile (`null` id = disabled). */
export function useDriver(driverId: ID | null | undefined) {
  return useQuery({
    queryKey: qk.driver(driverId ?? ''),
    queryFn: () => services.rides.getDriver(driverId as ID),
    enabled: !!driverId,
  });
}

/** A driver's upcoming trips, soonest first. */
export function useDriverTrips(driverId: ID | null | undefined) {
  return useQuery({
    queryKey: qk.driverTrips(driverId ?? ''),
    queryFn: () => services.rides.listDriverTrips(driverId as ID),
    enabled: !!driverId,
  });
}

export function useDriverReviews(driverId: ID | null | undefined) {
  return useQuery({
    queryKey: qk.driverReviews(driverId ?? ''),
    queryFn: () => services.rides.listDriverReviews(driverId as ID),
    enabled: !!driverId,
  });
}

export function useTrip(tripId: ID | null | undefined) {
  return useQuery({
    queryKey: qk.trip(tripId ?? ''),
    queryFn: () => services.rides.getTrip(tripId as ID),
    enabled: !!tripId,
  });
}

/** Bookings where I am the rider, newest first. */
export function useMyBookings() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: qk.myBookings(), queryFn: () => services.rides.listMyBookings(), enabled: signedIn });
}

/** One booking with its trip, driver and rider (as rider or as driver). */
export function useBooking(bookingId: ID | null | undefined) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: qk.booking(bookingId ?? ''),
    queryFn: () => services.rides.getBooking(bookingId as ID),
    enabled: signedIn && !!bookingId,
  });
}

/** Asks the driver for seats; the booking starts as `requested` and the driver accepts or declines. */
export function useRequestBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: BookingRequestInput) => services.rides.requestBooking(input),
    onSuccess: (booking: Booking) => {
      void client.invalidateQueries({ queryKey: qk.myBookings() });
      void client.invalidateQueries({ queryKey: qk.trip(booking.tripId) });
      // Requesting opens the chat with the driver.
      void client.invalidateQueries({ queryKey: qk.threads() });
    },
  });
}

export function useCancelBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { bookingId: ID; reason?: string }) => services.rides.cancelBooking(input.bookingId, input.reason),
    onSuccess: (booking: Booking) => {
      applyBooking(client, booking);
      // The rest of the booking depends on its status (the driver's full plate, the trip group).
      void client.invalidateQueries({ queryKey: qk.booking(booking.id) });
      void client.invalidateQueries({ queryKey: qk.myBookings() });
      // A confirmed seat frees up.
      void client.invalidateQueries({ queryKey: qk.trip(booking.tripId) });
      void client.invalidateQueries({ queryKey: qk.drivers() });
    },
  });
}

/** Rates the other person of a finished booking (rider → driver or driver → rider). */
export function useRateBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { bookingId: ID; stars: number; comment?: string }) =>
      services.rides.rateBooking(input.bookingId, input.stars, input.comment),
    onSuccess: (_void, input) => {
      void client.invalidateQueries({ queryKey: qk.booking(input.bookingId) });
      void client.invalidateQueries({ queryKey: qk.myBookings() });
      void client.invalidateQueries({ queryKey: qk.tripBookingsAll() });
      // Ratings and reviews change on the profile pages.
      void client.invalidateQueries({ queryKey: ['driver'] });
      void client.invalidateQueries({ queryKey: ['profile'] });
    },
  });
}
