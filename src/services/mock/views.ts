/**
 * Turns database records into contract objects for one viewer, applying the privacy rules
 * (SPEC §7, ARCHITECTURE §10.4). Objects are always built field by field, never spread from a
 * record, so private fields (exact bases, phone, full plate, exact pickups) cannot leak by accident.
 */
import { PRIVACY_GRID_M } from '@/config/app';
import { carColors } from '@/theme/tokens';
import { firstName, maskPlate, publicAlias, snapToGrid } from '@/utils/privacy';

import type {
  Booking,
  BookingWithContext,
  ChatMessage,
  ChatThread,
  DriverBase,
  DriverBasePrivate,
  DriverProfile,
  HazardReport,
  ID,
  LanguageCode,
  LatLng,
  Me,
  MessageStatus,
  PublicProfile,
  Review,
  TrafficSegment,
  Trip,
  TripEndpoint,
} from '../types';
import { ServiceError } from '../contracts';
import type { MockContext } from './context';
import type {
  BaseRecord,
  BookingRecord,
  DriverRecord,
  EndpointRecord,
  MessageRecord,
  ReportRecord,
  ReviewRecord,
  ThreadRecord,
  TrafficRecord,
  TripRecord,
  UserRecord,
} from './db';
import { areaNameAt } from './places';

/** Public radius drawn around a driver's approximate base. */
export const BASE_RADIUS_M = 600;

/** Bookings whose seats are held. */
export const SEAT_HOLDING: readonly Booking['status'][] = ['confirmed', 'completed', 'no_show'];

const copyPoint = (p: LatLng): LatLng => ({ latitude: p.latitude, longitude: p.longitude });

function definedOnly<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) if (value[key] === undefined) delete value[key];
  return value;
}

// --- people -----------------------------------------------------------------------------------

export function publicProfile(ctx: MockContext, user: UserRecord): PublicProfile {
  const driver = ctx.db.drivers[user.id];
  const altNames = user.altNames && Object.keys(user.altNames).length ? { ...user.altNames } : undefined;
  return definedOnly({
    id: user.id,
    displayName: user.displayName,
    altNames,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl,
    rating: user.ratingCount > 0 ? Math.round((user.ratingSum / user.ratingCount) * 10) / 10 : null,
    ratingCount: user.ratingCount,
    isDriver: Boolean(driver),
    driverVerified: driver?.verification === 'verified',
    memberSince: user.memberSince,
    languages: [...user.languages],
    reputation: user.reputation,
  });
}

/** What people who are not on a trip see about its riders: first name and avatar colour. */
export function firstNameProfile(ctx: MockContext, user: UserRecord): PublicProfile {
  const full = publicProfile(ctx, user);
  const altNames: Partial<Record<LanguageCode, string>> = {};
  for (const [language, name] of Object.entries(user.altNames ?? {}) as [LanguageCode, string | undefined][]) {
    if (name) altNames[language] = firstName(name);
  }
  return definedOnly({
    ...full,
    displayName: firstName(user.displayName),
    altNames: Object.keys(altNames).length ? altNames : undefined,
    avatarUrl: undefined,
  });
}

export function meView(ctx: MockContext, user: UserRecord): Me {
  return definedOnly({
    ...publicProfile(ctx, user),
    phone: user.phone ?? '',
    homePlace: user.homePlace ? structuredPlace(user.homePlace) : undefined,
    workPlace: user.workPlace ? structuredPlace(user.workPlace) : undefined,
    hasDriverProfile: Boolean(ctx.db.drivers[user.id]),
  });
}

function structuredPlace<T extends object>(place: T): T {
  return JSON.parse(JSON.stringify(place)) as T;
}

// --- drivers ----------------------------------------------------------------------------------

export function publicBase(ctx: MockContext, base: BaseRecord): DriverBase {
  return {
    kind: base.kind,
    areaName: ctx.text(base.areaName),
    approxCenter: snapToGrid(base.exact, PRIVACY_GRID_M.driverBase),
    approxRadiusM: BASE_RADIUS_M,
  };
}

export function privateBase(ctx: MockContext, base: BaseRecord): DriverBasePrivate {
  return { ...publicBase(ctx, base), exact: copyPoint(base.exact) };
}

export function driverView(ctx: MockContext, driver: DriverRecord, opts: { showPlate: boolean }): DriverProfile | null {
  const user = ctx.user(driver.userId);
  if (!user) return null;
  const v = driver.vehicle;
  const colorHex = v.colorHex ?? (v.color in carColors ? carColors[v.color as keyof typeof carColors] : undefined);
  return definedOnly({
    userId: driver.userId,
    profile: publicProfile(ctx, user),
    vehicle: definedOnly({
      make: v.make,
      model: v.model,
      color: v.color,
      colorHex,
      year: v.year,
      plateMasked: maskPlate(v.plate),
      plate: opts.showPlate ? v.plate : undefined,
      seats: v.seats,
      hasAirConditioning: v.hasAirConditioning,
    }),
    bases: driver.bases.map((b) => publicBase(ctx, b)),
    verification: driver.verification,
    bio: ctx.text(driver.bio),
    completedTrips: driver.completedTrips,
    reliability: driver.reliability,
    responseMinutes: driver.responseMinutes,
    preferences: definedOnly({
      smokingAllowed: driver.preferences.smokingAllowed,
      luggageOk: driver.preferences.luggageOk,
      note: ctx.text(driver.preferences.note),
    }),
  });
}

// --- trips & bookings -------------------------------------------------------------------------

export function bookingsOfTrip(ctx: MockContext, tripId: ID): BookingRecord[] {
  return Object.values(ctx.db.bookings).filter((b) => b.tripId === tripId);
}

export function seatsTaken(ctx: MockContext, tripId: ID): number {
  return bookingsOfTrip(ctx, tripId)
    .filter((b) => SEAT_HOLDING.includes(b.status))
    .reduce((sum, b) => sum + b.seats, 0);
}

export function seatsLeft(ctx: MockContext, trip: TripRecord): number {
  return Math.max(0, trip.seatsTotal - seatsTaken(ctx, trip.id));
}

function endpointView(ctx: MockContext, e: EndpointRecord): TripEndpoint {
  // A driver's home or work is public only as its grid cell centre (stored that way too; snapping is idempotent).
  const location = e.baseKind ? snapToGrid(e.location, PRIVACY_GRID_M.driverBase) : copyPoint(e.location);
  return definedOnly({ label: ctx.text(e.label), location, baseKind: e.baseKind });
}

/** Is `viewerId` the driver or a rider holding a seat on this trip? */
export function isOnTrip(ctx: MockContext, trip: TripRecord, viewerId: ID | null): boolean {
  if (!viewerId) return false;
  if (trip.driverId === viewerId) return true;
  return bookingsOfTrip(ctx, trip.id).some((b) => b.riderId === viewerId && SEAT_HOLDING.includes(b.status));
}

export function tripView(ctx: MockContext, trip: TripRecord, viewerId: ID | null): Trip {
  const onTrip = isOnTrip(ctx, trip, viewerId);
  const riders = bookingsOfTrip(ctx, trip.id)
    .filter((b) => b.status === 'confirmed' || b.status === 'completed')
    .map((b) => ctx.user(b.riderId))
    .filter((u): u is UserRecord => Boolean(u))
    .map((u) => (onTrip ? publicProfile(ctx, u) : firstNameProfile(ctx, u)));
  return definedOnly({
    id: trip.id,
    driverId: trip.driverId,
    date: trip.date,
    departureTime: trip.departureTime,
    flexMinutes: trip.flexMinutes,
    from: endpointView(ctx, trip.from),
    to: endpointView(ctx, trip.to),
    seatsTotal: trip.seatsTotal,
    seatsBooked: seatsTaken(ctx, trip.id),
    status: trip.status,
    note: ctx.text(trip.note),
    repeatWeekdays: trip.repeatWeekdays ? [...trip.repeatWeekdays] : undefined,
    createdAt: trip.createdAt,
    riders,
    groupThreadId: onTrip ? trip.groupThreadId : undefined,
  });
}

/** The driver sees the exact pickup only once they accepted the rider (ARCHITECTURE §10.4). */
export function bookingView(ctx: MockContext, b: BookingRecord, viewerId: ID | null): Booking {
  const exact = viewerId === b.riderId || SEAT_HOLDING.includes(b.status);
  const pickup = exact
    ? { label: ctx.text(b.pickup.label), location: copyPoint(b.pickup.location) }
    : {
        label: ctx.text(areaNameAt(ctx, b.pickup.location)),
        location: snapToGrid(b.pickup.location, PRIVACY_GRID_M.driverBase),
      };
  let dropoff: Booking['dropoff'];
  if (b.dropoff) {
    dropoff =
      exact || !b.dropoff.location
        ? definedOnly({ label: ctx.text(b.dropoff.label), location: b.dropoff.location && copyPoint(b.dropoff.location) })
        : {
            label: ctx.text(areaNameAt(ctx, b.dropoff.location)),
            location: snapToGrid(b.dropoff.location, PRIVACY_GRID_M.driverBase),
          };
  }
  return definedOnly({
    id: b.id,
    tripId: b.tripId,
    driverId: b.driverId,
    riderId: b.riderId,
    seats: b.seats,
    pickup,
    dropoff,
    note: ctx.text(b.note),
    status: b.status,
    cancelledBy: b.cancelledBy,
    cancelReason: b.cancelReason,
    agreedPrice: b.agreedPrice ? { ...b.agreedPrice } : undefined,
    threadId: b.threadId,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    pickedUpAt: b.pickedUpAt,
    ratingByRider: b.ratingByRider,
    ratingByDriver: b.ratingByDriver,
  });
}

export function bookingContext(ctx: MockContext, b: BookingRecord, viewerId: ID | null): BookingWithContext | null {
  const trip = ctx.db.trips[b.tripId];
  const driver = ctx.db.drivers[b.driverId];
  const rider = ctx.user(b.riderId);
  if (!trip || !driver || !rider) return null;
  const showPlate = viewerId === b.driverId || (viewerId === b.riderId && b.status === 'confirmed');
  const driverProfile = driverView(ctx, driver, { showPlate });
  if (!driverProfile) return null;
  return {
    booking: bookingView(ctx, b, viewerId),
    trip: tripView(ctx, trip, viewerId),
    driver: driverProfile,
    rider: publicProfile(ctx, rider),
  };
}

// --- community --------------------------------------------------------------------------------

/** Stands in for a reporter's user id in report views: only the reporter's own id is ever shown (privacy). */
const REPORTER_HANDLE_PREFIX = 'reporter:';

/** The user a block or user-report refers to: a real id, or the handle of a report's reporter. */
export function resolveUserRef(ctx: MockContext, ref: ID): ID {
  if (!ref.startsWith(REPORTER_HANDLE_PREFIX)) return ref;
  const report = ctx.db.reports[ref.slice(REPORTER_HANDLE_PREFIX.length)];
  if (!report) throw new ServiceError('not_found', 'Report is gone');
  return report.reporterId;
}

export function reportView(ctx: MockContext, r: ReportRecord, viewerId: ID | null): HazardReport {
  const reporter = ctx.user(r.reporterId);
  return definedOnly({
    id: r.id,
    type: r.type,
    subtype: r.subtype,
    location: copyPoint(r.location),
    heading: r.heading,
    roadName: ctx.text(r.roadName),
    note: ctx.text(r.note),
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    lastConfirmedAt: r.lastConfirmedAt,
    reporter: {
      id: viewerId === r.reporterId ? r.reporterId : `${REPORTER_HANDLE_PREFIX}${r.id}`,
      alias: reporter ? publicAlias(ctx.nameOf(reporter)) : '',
      reputation: reporter?.reputation ?? 0,
      avatarColor: reporter?.avatarColor ?? carColors.grey,
    },
    stillThereCount: r.stillThereCount,
    notThereCount: r.notThereCount,
    thanksCount: r.thanksCount,
    myVote: viewerId ? r.votes[viewerId] : undefined,
    iThanked: viewerId ? r.thankedBy.includes(viewerId) : false,
    mine: viewerId === r.reporterId,
  });
}

export function trafficView(t: TrafficRecord): TrafficSegment {
  return definedOnly({
    id: t.id,
    severity: t.severity,
    geometry: t.geometry.map(copyPoint),
    speedKmh: t.speedKmh,
    delayS: t.delayS,
    updatedAt: t.updatedAt,
  });
}

// --- chat -------------------------------------------------------------------------------------

const byCreated = (a: { createdAt: string }, b: { createdAt: string }) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt);

export function threadMessages(ctx: MockContext, threadId: ID): MessageRecord[] {
  return Object.values(ctx.db.messages)
    .filter((m) => m.threadId === threadId)
    .sort(byCreated);
}

function messageStatus(ctx: MockContext, m: MessageRecord, viewerId: ID | null): MessageStatus {
  const thread = ctx.db.threads[m.threadId];
  if (!thread || m.senderId === 'system') return 'delivered';
  const created = Date.parse(m.createdAt);
  if (m.senderId === viewerId) {
    const readByOther = thread.participantIds.some(
      (id) => id !== viewerId && Date.parse(thread.lastReadAt[id] ?? '1970-01-01T00:00:00Z') >= created,
    );
    return readByOther ? 'read' : 'sent';
  }
  const mine = viewerId ? thread.lastReadAt[viewerId] : undefined;
  return mine && Date.parse(mine) >= created ? 'read' : 'delivered';
}

export function messageView(ctx: MockContext, m: MessageRecord, viewerId: ID | null): ChatMessage {
  let systemParams = m.systemParams ? { ...m.systemParams } : undefined;
  if (m.systemUserParams) {
    systemParams = systemParams ?? {};
    for (const [name, userId] of Object.entries(m.systemUserParams)) {
      const user = ctx.user(userId);
      systemParams[name] = user ? firstName(ctx.nameOf(user)) : '';
    }
  }
  return definedOnly({
    id: m.id,
    threadId: m.threadId,
    senderId: m.senderId,
    kind: m.kind,
    text: ctx.text(m.text),
    priceOffer: m.priceOffer ? definedOnly({ ...m.priceOffer }) : undefined,
    location: m.location
      ? definedOnly({ label: ctx.text(m.location.label), location: copyPoint(m.location.location) })
      : undefined,
    systemKey: m.systemKey,
    systemParams,
    createdAt: m.createdAt,
    status: messageStatus(ctx, m, viewerId),
    clientId: m.clientId,
  });
}

export function unreadCount(ctx: MockContext, thread: ThreadRecord, viewerId: ID | null): number {
  if (!viewerId) return 0;
  const lastRead = Date.parse(thread.lastReadAt[viewerId] ?? '1970-01-01T00:00:00Z');
  return threadMessages(ctx, thread.id).filter((m) => m.senderId !== viewerId && Date.parse(m.createdAt) > lastRead)
    .length;
}

export function threadView(ctx: MockContext, thread: ThreadRecord, viewerId: ID | null): ChatThread {
  const messages = threadMessages(ctx, thread.id);
  const last = messages[messages.length - 1];
  const viewer = ctx.user(viewerId);
  const other = thread.kind === 'direct' ? thread.participantIds.find((id) => id !== viewerId) : undefined;
  return definedOnly({
    id: thread.id,
    kind: thread.kind,
    participants: thread.participantIds
      .map((id) => ctx.user(id))
      .filter((u): u is UserRecord => Boolean(u))
      .map((u) => publicProfile(ctx, u)),
    tripId: thread.tripId,
    bookingId: thread.bookingId,
    lastMessage: last ? messageView(ctx, last, viewerId) : undefined,
    unreadCount: unreadCount(ctx, thread, viewerId),
    updatedAt: thread.updatedAt,
    blockedByMe: other && viewer ? viewer.blocked.includes(other) : undefined,
  });
}

export function reviewView(ctx: MockContext, r: ReviewRecord): Review | null {
  const author = ctx.user(r.authorId);
  if (!author) return null;
  return definedOnly({
    id: r.id,
    bookingId: r.bookingId,
    author: publicProfile(ctx, author),
    stars: r.stars,
    comment: ctx.text(r.comment),
    createdAt: r.createdAt,
  });
}
