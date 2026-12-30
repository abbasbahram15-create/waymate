/** Driver side: my driver profile, the trips I offer, requests for them and the trip day. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { services } from '@/services';

import type { MyDriverProfile } from '../contracts';
import type {
  Booking,
  BookingWithContext,
  DriverProfileInput,
  ID,
  NewTripInput,
  Trip,
  VerificationDocKind,
  VerificationStatus,
} from '../types';
import {
  applyBooking,
  applyTrip,
  cancelRefetches,
  holdsBooking,
  restore,
  snapshot,
  updateBooking,
  type Snapshot,
} from './cache';
import { qk } from './query-keys';
import { useSignedIn } from './session';

/** My driver profile with the owner-only fields, or null before driver setup. */
export function useMyDriverProfile() {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: qk.myDriverProfile(),
    queryFn: () => services.rides.getMyDriverProfile(),
    enabled: signedIn,
  });
}

export function useUpsertDriverProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DriverProfileInput) => services.rides.upsertDriverProfile(input),
    onSuccess: (mine: MyDriverProfile) => {
      client.setQueryData(qk.myDriverProfile(), mine);
      // `Me.hasDriverProfile`, my public driver page and driver search change.
      void client.invalidateQueries({ queryKey: qk.me() });
      void client.invalidateQueries({ queryKey: qk.driver(mine.profile.userId) });
      void client.invalidateQueries({ queryKey: qk.drivers() });
    },
  });
}

/** Sends verification documents; the profile shows `pending` until they are checked. */
export function useSubmitVerification() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (docs: { kind: VerificationDocKind; uri: string }[]) => services.rides.submitVerification(docs),
    onSuccess: (verification: VerificationStatus) => {
      client.setQueryData<MyDriverProfile | null>(qk.myDriverProfile(), (mine) =>
        mine ? { ...mine, profile: { ...mine.profile, verification } } : mine,
      );
      void client.invalidateQueries({ queryKey: qk.myDriverProfile() });
    },
  });
}

/** Trips I offer as a driver, soonest first. */
export function useMyTrips() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: qk.myTrips(), queryFn: () => services.rides.listMyTrips(), enabled: signedIn });
}

/** After a trip changed: my lists, my public trip list and driver search. */
function useAfterTripChange() {
  const client = useQueryClient();
  return (trip: Trip) => {
    applyTrip(client, trip);
    void client.invalidateQueries({ queryKey: qk.myTrips() });
    void client.invalidateQueries({ queryKey: qk.driverTrips(trip.driverId) });
    void client.invalidateQueries({ queryKey: qk.drivers() });
  };
}

export function usePostTrip() {
  const afterChange = useAfterTripChange();
  return useMutation({
    mutationFn: (input: NewTripInput) => services.rides.postTrip(input),
    onSuccess: afterChange,
  });
}

export function useUpdateTrip() {
  const afterChange = useAfterTripChange();
  return useMutation({
    mutationFn: (input: { tripId: ID; patch: Partial<NewTripInput> }) => services.rides.updateTrip(input.tripId, input.patch),
    onSuccess: afterChange,
  });
}

export function useCancelTrip() {
  const client = useQueryClient();
  const afterChange = useAfterTripChange();
  return useMutation({
    mutationFn: (input: { tripId: ID; reason?: string }) => services.rides.cancelTrip(input.tripId, input.reason),
    onSuccess: (trip: Trip) => {
      afterChange(trip);
      // Every booking on the trip is cancelled with it.
      void client.invalidateQueries({ queryKey: qk.tripBookings(trip.id) });
    },
  });
}

/** Requests and bookings for one of my trips. */
export function useTripBookings(tripId: ID | null | undefined) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: qk.tripBookings(tripId ?? ''),
    queryFn: () => services.rides.listTripBookings(tripId as ID),
    enabled: signedIn && !!tripId,
  });
}

interface RespondContext {
  saved: Snapshot;
}

/**
 * Accept or decline a booking request. Optimistic: the request moves to confirmed/declined at once
 * (accepting also takes the seats on the trip) and rolls back if the server refuses, e.g.
 * `seats_unavailable`.
 */
export function useRespondToBooking() {
  const client = useQueryClient();
  return useMutation<Booking, Error, { bookingId: ID; accept: boolean; reason?: string }, RespondContext>({
    mutationFn: ({ bookingId, accept, reason }) => services.rides.respondToBooking(bookingId, accept, reason),
    onMutate: async ({ bookingId, accept }) => {
      const holds = holdsBooking(bookingId);
      await Promise.all([
        cancelRefetches(client, qk.tripBookingsAll(), holds),
        cancelRefetches(client, qk.booking(bookingId)),
      ]);
      const saved = [...snapshot(client, qk.tripBookingsAll(), holds), ...snapshot(client, qk.booking(bookingId))];
      updateBooking(client, bookingId, (b): BookingWithContext => {
        if (b.booking.status !== 'requested') return b;
        const seatsBooked = accept ? b.trip.seatsBooked + b.booking.seats : b.trip.seatsBooked;
        return {
          ...b,
          booking: { ...b.booking, status: accept ? 'confirmed' : 'declined' },
          trip: { ...b.trip, seatsBooked },
        };
      });
      return { saved };
    },
    onError: (_error, _vars, context) => restore(client, context?.saved),
    onSuccess: (booking) => {
      applyBooking(client, booking);
      // Seats on the trip, the trip group chat and other requests on a now full trip; the booking
      // detail shows the trip's riders and the exact pickup once accepted.
      void client.invalidateQueries({ queryKey: qk.booking(booking.id) });
      void client.invalidateQueries({ queryKey: qk.tripBookings(booking.tripId) });
      void client.invalidateQueries({ queryKey: qk.trip(booking.tripId) });
      void client.invalidateQueries({ queryKey: qk.myTrips() });
      void client.invalidateQueries({ queryKey: qk.threads() });
    },
  });
}

/** Trip day: start, pick up each rider, complete. */
export function useStartTrip() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (tripId: ID) => services.rides.startTrip(tripId),
    onSuccess: (trip: Trip) => {
      applyTrip(client, trip);
      void client.invalidateQueries({ queryKey: qk.myTrips() });
      void client.invalidateQueries({ queryKey: qk.liveTrip(trip.id) });
    },
  });
}

export function useMarkPickedUp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (bookingId: ID) => services.rides.markPickedUp(bookingId),
    onSuccess: (booking: Booking) => {
      applyBooking(client, booking);
      void client.invalidateQueries({ queryKey: qk.liveTrip(booking.tripId) });
    },
  });
}

export function useCompleteTrip() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (tripId: ID) => services.rides.completeTrip(tripId),
    onSuccess: (trip: Trip) => {
      applyTrip(client, trip);
      void client.invalidateQueries({ queryKey: qk.myTrips() });
      void client.invalidateQueries({ queryKey: qk.tripBookings(trip.id) });
      void client.invalidateQueries({ queryKey: qk.liveTrip(trip.id) });
      // Completed trips count on the driver profile.
      void client.invalidateQueries({ queryKey: qk.myDriverProfile() });
    },
  });
}

/** Live position and phase of a trip on the day of travel; realtime-sync keeps it current. */
export function useLiveTrip(tripId: ID | null | undefined, enabled = true) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: qk.liveTrip(tripId ?? ''),
    queryFn: () => services.rides.getLiveTrip(tripId as ID),
    enabled: enabled && signedIn && !!tripId,
  });
}
