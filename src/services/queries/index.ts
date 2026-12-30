/**
 * Query hooks (F2). Screens import data hooks from '@/services/queries'. Each returns a TanStack Query
 * result; keys live in `qk`; location keys use 200 m cells (`cellCenter`).
 */
export { cellCenter, LOCATION_CELL_M, qk } from './query-keys';
export { useMyId, useSignedIn } from './session';

// Profile
export { useMe, useUpdateMe } from './use-me';
export { useBlockedUsers, useBlockUser, usePublicProfile, useReportUser, useUnblockUser } from './use-profile';

// Reports and presence
export {
  useCreateReport,
  useRemoveReport,
  useReportsNear,
  useThankReport,
  useTrafficNear,
  useVoteReport,
} from './use-reports';
export { useNearbyUsers } from './use-presence';

// Rider side
export {
  useBooking,
  useCancelBooking,
  useDriver,
  useDriverReviews,
  useDriverTrips,
  useMyBookings,
  useNearbyDrivers,
  useRateBooking,
  useRequestBooking,
  useTrip,
} from './use-rides';

// Driver side
export {
  useCancelTrip,
  useCompleteTrip,
  useLiveTrip,
  useMarkPickedUp,
  useMyDriverProfile,
  useMyTrips,
  usePostTrip,
  useRespondToBooking,
  useStartTrip,
  useSubmitVerification,
  useTripBookings,
  useUpdateTrip,
  useUpsertDriverProfile,
} from './use-driver';

// Chat
export {
  MESSAGES_PAGE_SIZE,
  resendInput,
  useMarkRead,
  useMessages,
  useOpenDirectThread,
  useRespondToPriceOffer,
  useSendMessage,
  useThread,
  useThreads,
  useTypingUsers,
} from './use-chat';
export { useUnreadCount } from './use-unread-count';

// Places and routes
export {
  cleanQuery,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MIN_CHARS,
  usePlaceSearch,
  useReverseGeocode,
  type PlaceSearchResult,
} from './use-places';
export { normalizeRouteRequest, useRoutes } from './use-routes';

// Realtime
export { useRealtimeSync } from './realtime-sync';
