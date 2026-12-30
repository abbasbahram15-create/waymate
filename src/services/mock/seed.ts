/**
 * The demo world (SPEC §8), built around the user's position or Baghdad: 12 drivers with home/work
 * areas named after real neighbourhoods (generic district labels outside the nine big cities), trips
 * for today and the next 7 Baghdad dates (everyone drives tomorrow), 10 road reports and 3 traffic
 * segments along real roads, my two bookings (one confirmed with an agreed price, one requested),
 * three chats, and reviews. Deterministic for a given backend seed and centre.
 */
import { ENABLED_REPORT_TYPES, MAX_BOOKING_DAYS_AHEAD, PRIVACY_GRID_M } from '@/config/app';
import { avatarColors } from '@/theme/tokens';
import { bearingDeg, densifyLine, destinationPoint, distanceM, lineLengthM, nearestOnLine, sliceLine } from '@/utils/geo';
import { newId } from '@/utils/id';
import { snapToGrid } from '@/utils/privacy';
import { addDays, daysBetween, toInstant, weekdayOf } from '@/utils/time';

import { REPORT_LIFETIME_MIN, REPORT_SUBTYPES, isReportActive } from '../rules/reports';
import type { ID, LatLng, ReportSubtype, ReportType, TrafficSeverity } from '../types';
import { CITIES, type CityDef, GENERIC_AREAS, GENERIC_ROADS } from './areas';
import type { MockContext } from './context';
import {
  type BaseRecord,
  type BookingRecord,
  type Db,
  type DriverRecord,
  emptyDb,
  type LocalParam,
  type LocalString,
  type MessageRecord,
  type ReportRecord,
  type SeedArea,
  type SeedRoad,
  type SystemKey,
  type ThreadRecord,
  type TripRecord,
} from './db';
import { DRIVER_DEFS, ME_DEF, RIDER_DEFS } from './names';
import { completeTripRecord, emitMe } from './ops';
import { areaNameAt } from './places';
import { type Rng, rngFor } from './random';
import { insertReport } from './reports';
import { DEMO_PHONE, DEMO_USER_ID, driverIdOf, riderIdOf, SEED_IDS, seedTripId } from './seed-ids';
import { extendSeries, tripLeavesBy } from './trips';
import { seatsLeft } from './views';

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** A known city counts as "here" within this distance of its centre. */
const CITY_RADIUS_M = 35_000;
/** Reports and traffic are placed on roads this close to the centre. */
const ROAD_RADIUS_M = 4500;

const TRIP_NOTES: readonly SystemKey[] = ['demo.tripNote.mainRoad', 'demo.tripNote.wait'];
const DRIVER_REVIEWS: readonly SystemKey[] = [
  'demo.review.punctual',
  'demo.review.cleanCar',
  'demo.review.waited',
  'demo.review.comfortable',
  'demo.review.again',
  'demo.review.informed',
];
const REPORT_WEIGHTS: Record<ReportType, number> = {
  traffic: 4,
  hazard: 3,
  police: 1.5,
  checkpoint: 1.5,
  accident: 1,
  closure: 0.5,
};
const SEVERITY_SPEED_KMH: Record<TrafficSeverity, number> = { moderate: 28, heavy: 14, standstill: 4 };
/** Free-flow city speed used to estimate traffic delays. */
const FREE_FLOW_KMH = 45;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** A stored text as a message parameter (system keys are expanded into all three languages). */
export function localParam(ctx: MockContext, value: LocalString): LocalParam {
  if (typeof value === 'string' || 'l' in value) return value;
  return { l: { en: ctx.text(value, 'en'), ar: ctx.text(value, 'ar'), ckb: ctx.text(value, 'ckb') } };
}

function nearestCity(center: LatLng, maxM = Infinity): CityDef | undefined {
  let best: CityDef | undefined;
  let bestD = Infinity;
  for (const city of CITIES) {
    const d = distanceM(center, city.center);
    if (d < bestD) {
      best = city;
      bestD = d;
    }
  }
  return bestD <= maxM ? best : undefined;
}

function pickWeighted<T extends string>(rng: Rng, items: readonly T[], weight: (item: T) => number): T | undefined {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (total <= 0) return undefined;
  let r = rng.next() * total;
  for (const item of items) {
    r -= weight(item);
    if (r < 0) return item;
  }
  return items[items.length - 1];
}

/** Simulated people (they report, ride and chat in the demo). */
export function simulatedUserIds(ctx: MockContext): ID[] {
  return Object.values(ctx.db.users)
    .filter((u) => u.persona === 'driver' || u.persona === 'rider')
    .map((u) => u.id);
}

function baseEndpoint(base: BaseRecord): TripRecord['from'] {
  return { label: base.areaName, location: snapToGrid(base.exact, PRIVACY_GRID_M.driverBase), baseKind: base.kind };
}

// ---------------------------------------------------------------------------
// Areas and roads
// ---------------------------------------------------------------------------

function seedAreas(center: LatLng, city: CityDef | undefined): SeedArea[] {
  const known: SeedArea[] = (city?.areas ?? []).map((a) => ({
    key: `${city?.key}:${a.key}`,
    name: { l: a.name },
    location: a.location,
  }));
  if (known.filter((a) => distanceM(center, a.location) <= 12_000).length >= 4) return known;
  // Outside the big cities (or at their edge): generic district labels around the centre.
  const generic: SeedArea[] = GENERIC_AREAS.map((g) => ({
    key: g.key,
    name: { k: `demo.area.${g.key}` },
    location: g.distanceM === 0 ? { ...center } : destinationPoint(center, g.distanceM, g.bearing),
  }));
  return [...generic, ...known];
}

function seedRoads(center: LatLng, city: CityDef | undefined, rng: Rng): SeedRoad[] {
  const known: SeedRoad[] = (city?.roads ?? [])
    .filter((r) => r.line.length >= 2 && nearestOnLine(r.line, center).offsetM <= ROAD_RADIUS_M)
    .map((r) => ({ key: `${city?.key}:${r.key}`, name: { l: r.name }, line: r.line }));
  if (known.length >= 3) return known;
  const synthetic: SeedRoad[] = GENERIC_ROADS.map((g) => {
    const shift = rng.range(-900, 900);
    const mid = destinationPoint(center, Math.abs(shift), g.bearing + (shift >= 0 ? 90 : -90));
    const bend = rng.range(-8, 8);
    return {
      key: g.key,
      name: { k: `demo.road.${g.key}` },
      line: [
        destinationPoint(mid, 3600, g.bearing + 180 + bend),
        mid,
        destinationPoint(mid, 3600, g.bearing - bend),
      ],
    };
  });
  return [...known, ...synthetic];
}

interface RoadSpot {
  point: LatLng;
  heading: number;
  road: SeedRoad;
}

/** Points along the seeded roads near `center`, with a direction of travel. */
function roadSpots(ctx: MockContext, center: LatLng, maxM: number): RoadSpot[] {
  const spots: RoadSpot[] = [];
  for (const road of ctx.db.seed?.roads ?? []) {
    const line = densifyLine(road.line, 120);
    for (let i = 0; i < line.length - 1; i++) {
      if (distanceM(center, line[i]) > maxM) continue;
      spots.push({ point: line[i], heading: bearingDeg(line[i], line[i + 1]), road });
    }
  }
  return spots;
}

function pickSpot(rng: Rng, spots: RoadSpot[], center: LatLng, taken: LatLng[]): RoadSpot {
  for (let attempt = 0; attempt < 12 && spots.length; attempt++) {
    const spot = rng.pick(spots);
    if (taken.every((p) => distanceM(p, spot.point) > 350)) return { ...spot, heading: rng.chance(0.5) ? spot.heading : spot.heading + 180 };
  }
  if (spots.length) return rng.pick(spots);
  const point = destinationPoint(center, rng.range(300, 3000), rng.range(0, 360));
  return { point, heading: rng.range(0, 360), road: { key: 'none', name: '', line: [] } };
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

function seedPeople(ctx: MockContext, rng: Rng): void {
  const now = ctx.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  if (!ctx.db.users[DEMO_USER_ID]) {
    ctx.db.users[DEMO_USER_ID] = {
      id: DEMO_USER_ID,
      persona: 'me',
      phone: DEMO_PHONE,
      displayName: ME_DEF.displayName,
      altNames: { ...ME_DEF.altNames },
      avatarColor: avatarColors[0],
      languages: [...ME_DEF.languages],
      memberSince: iso(now - 412 * DAY),
      reputation: 135,
      ratingSum: 69,
      ratingCount: 14,
      blocked: [],
    };
  }
  DRIVER_DEFS.forEach((def, i) => {
    const id = driverIdOf(def.key);
    ctx.db.users[id] = {
      id,
      persona: 'driver',
      displayName: def.displayName,
      altNames: { ...def.altNames },
      avatarColor: avatarColors[(i + 1) % avatarColors.length],
      languages: [...def.languages],
      memberSince: iso(now - rng.int(120, 1500) * DAY),
      reputation: rng.int(20, 480),
      ratingSum: def.rating === null ? 0 : Math.round(def.rating * def.ratingCount),
      ratingCount: def.rating === null ? 0 : def.ratingCount,
      blocked: [],
    };
  });
  RIDER_DEFS.forEach((def, i) => {
    const id = riderIdOf(def.key);
    const count = rng.int(3, 28);
    ctx.db.users[id] = {
      id,
      persona: 'rider',
      displayName: def.displayName,
      altNames: { ...def.altNames },
      avatarColor: avatarColors[(i + 4) % avatarColors.length],
      languages: [...def.languages],
      memberSince: iso(now - rng.int(30, 900) * DAY),
      reputation: rng.int(0, 160),
      ratingSum: Math.round(count * rng.range(4.4, 5)),
      ratingCount: count,
      blocked: [],
    };
  });
}

function seedDrivers(ctx: MockContext, rng: Rng, center: LatLng): void {
  const seed = ctx.db.seed;
  if (!seed) return;
  const byDistance = [...seed.areas].sort((a, b) => distanceM(center, a.location) - distanceM(center, b.location));
  DRIVER_DEFS.forEach((def, i) => {
    const id = driverIdOf(def.key);
    // Most drivers live within ~3 km, the rest in the neighbourhoods around.
    const home =
      i < 7
        ? destinationPoint(center, rng.range(400, 2800), rng.range(0, 360))
        : destinationPoint(byDistance[(i - 7) % byDistance.length].location, rng.range(80, 350), rng.range(0, 360));
    const workAreas = seed.areas.filter((a) => {
      const d = distanceM(home, a.location);
      return d >= 3000 && d <= 9000;
    });
    const work = workAreas.length
      ? destinationPoint(rng.pick(workAreas).location, rng.range(50, 300), rng.range(0, 360))
      : destinationPoint(home, rng.range(3500, 7000), rng.range(0, 360));
    const record: DriverRecord = {
      userId: id,
      vehicle: {
        make: def.vehicle.make,
        model: def.vehicle.model,
        color: def.vehicle.color,
        year: def.vehicle.year,
        plate: `${seed.plateProvince} ${rng.int(10_000, 999_999)}`,
        seats: def.vehicle.seats,
        hasAirConditioning: def.vehicle.hasAirConditioning,
      },
      bases: [
        { kind: 'home', exact: home, areaName: areaNameAt(ctx, home) },
        { kind: 'work', exact: work, areaName: areaNameAt(ctx, work) },
      ],
      verification: def.verification,
      bio: def.bio ? { k: def.bio } : undefined,
      completedTrips: def.completedTrips,
      reliability: def.reliability,
      responseMinutes: def.responseMinutes,
      preferences: {
        smokingAllowed: def.smokingAllowed,
        luggageOk: def.luggageOk,
        note: def.note ? { k: def.note } : undefined,
      },
      schedule: { morning: def.morning, evening: def.evening, weekends: def.weekends },
      createdAt: ctx.db.users[id]?.memberSince ?? ctx.nowIso(),
    };
    ctx.db.drivers[id] = record;
  });
}

// ---------------------------------------------------------------------------
// Trips and bookings
// ---------------------------------------------------------------------------

/**
 * Trips of the simulated drivers for today (still ahead) and the next 7 days: morning home → work,
 * evening work → home, Sunday–Thursday unless the driver also works weekends. In a fresh world every
 * driver drives tomorrow. Ids are stable (`trip-<driver>-<days since seed>-am|pm`).
 */
export function addSeededTrips(ctx: MockContext, rng: Rng, opts: { firstSeed: boolean }): TripRecord[] {
  const seed = ctx.db.seed;
  if (!seed) return [];
  const today = ctx.today();
  const created: TripRecord[] = [];
  for (const def of DRIVER_DEFS) {
    const driverId = driverIdOf(def.key);
    const driver = ctx.db.drivers[driverId];
    const home = driver?.bases.find((b) => b.kind === 'home');
    const work = driver?.bases.find((b) => b.kind === 'work');
    if (!driver?.schedule || !home || !work) continue;
    const schedule = driver.schedule;
    for (let i = 0; i <= MAX_BOOKING_DAYS_AHEAD; i++) {
      const date = addDays(today, i);
      const weekend = weekdayOf(date) === 5 || weekdayOf(date) === 6;
      if (weekend && !schedule.weekends && !(opts.firstSeed && i === 1)) continue;
      const offset = daysBetween(seed.date, date);
      for (const slot of ['am', 'pm'] as const) {
        const id = seedTripId(def.key, offset, slot);
        const time = slot === 'am' ? schedule.morning : schedule.evening;
        if (ctx.db.trips[id] || toInstant(date, time).getTime() <= ctx.now()) continue;
        const [from, to] = slot === 'am' ? [home, work] : [work, home];
        const trip: TripRecord = {
          id,
          driverId,
          date,
          departureTime: time,
          flexMinutes: rng.pick([0, 10, 15, 15, 30]),
          from: baseEndpoint(from),
          to: baseEndpoint(to),
          seatsTotal: driver.vehicle.seats,
          status: 'scheduled',
          note: rng.chance(0.25) ? { k: rng.pick(TRIP_NOTES) } : undefined,
          repeatWeekdays: schedule.weekends ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4],
          seriesId: `series-${def.key}-${slot}`,
          createdAt: ctx.nowIso(-rng.int(1, 72) * HOUR),
        };
        ctx.db.trips[id] = trip;
        created.push(trip);
      }
    }
  }
  return created;
}

/** Simulated riders already on some trips, so seats and rider avatars look real. */
function seedRiderBookings(ctx: MockContext, rng: Rng, trips: TripRecord[]): void {
  for (const trip of trips) {
    if (trip.id === SEED_IDS.trips.karwanTomorrowMorning) continue;
    const withMe = trip.id === SEED_IDS.trips.ahmedTomorrowMorning;
    if (!withMe && !rng.chance(0.35)) continue;
    const riderKey = withMe ? 'sara' : rng.pick(RIDER_DEFS).key;
    const seats = !withMe && trip.seatsTotal >= 4 && rng.chance(0.2) ? 2 : 1;
    // Always leave at least two seats for the demo user.
    if (seatsLeft(ctx, trip) - seats < 2) continue;
    const pickup = destinationPoint(trip.from.location, rng.range(200, 1500), rng.range(0, 360));
    const createdAt = withMe ? ctx.nowIso(-25 * HOUR) : ctx.nowIso(-rng.int(30, 2000) * MINUTE);
    const booking: BookingRecord = {
      id: `bk-${riderKey}-${trip.id}`,
      tripId: trip.id,
      driverId: trip.driverId,
      riderId: riderIdOf(riderKey),
      seats,
      pickup: { label: areaNameAt(ctx, pickup), location: pickup },
      status: 'confirmed',
      createdAt,
      updatedAt: createdAt,
    };
    ctx.db.bookings[booking.id] = booking;
  }
}

/** Raw seeded chat content (no events: nothing listens while the world is built). */
class ChatWriter {
  private count = 0;

  constructor(
    private readonly ctx: MockContext,
    private readonly thread: ThreadRecord,
  ) {
    ctx.db.threads[thread.id] = thread;
  }

  add(minutesAgo: number, input: Omit<MessageRecord, 'id' | 'threadId' | 'createdAt'>): MessageRecord {
    const createdAt = this.ctx.nowIso(-minutesAgo * MINUTE);
    const message: MessageRecord = { ...input, id: `${this.thread.id}-m${++this.count}`, threadId: this.thread.id, createdAt };
    this.ctx.db.messages[message.id] = message;
    if (Date.parse(createdAt) > Date.parse(this.thread.updatedAt)) this.thread.updatedAt = createdAt;
    if (input.senderId !== 'system') this.readUpTo(input.senderId, minutesAgo);
    return message;
  }

  text(minutesAgo: number, senderId: ID, text: LocalString): MessageRecord {
    return this.add(minutesAgo, { senderId, kind: 'text', text });
  }

  system(minutesAgo: number, key: string, params?: Record<string, string | number>, userParams?: Record<string, ID>) {
    return this.add(minutesAgo, { senderId: 'system', kind: 'system', systemKey: key, systemParams: params, systemUserParams: userParams });
  }

  readUpTo(userId: ID, minutesAgo: number): void {
    const at = this.ctx.nowIso(-minutesAgo * MINUTE);
    const current = this.thread.lastReadAt[userId];
    if (!current || Date.parse(current) < Date.parse(at)) this.thread.lastReadAt[userId] = at;
  }
}

function newThread(ctx: MockContext, input: Omit<ThreadRecord, 'createdAt' | 'updatedAt' | 'lastReadAt'>, minutesAgo: number): ThreadRecord {
  const at = ctx.nowIso(-minutesAgo * MINUTE);
  return { ...input, createdAt: at, updatedAt: at, lastReadAt: {} };
}

/** My bookings as a rider and their three chats. */
function seedMyRides(ctx: MockContext, rng: Rng, center: LatLng): void {
  const me = DEMO_USER_ID;
  const ahmedTrip = ctx.db.trips[SEED_IDS.trips.ahmedTomorrowMorning];
  const mustafaTrip = ctx.db.trips[SEED_IDS.trips.mustafaTomorrowEvening];
  const ahmed = driverIdOf('ahmed');
  const mustafa = driverIdOf('mustafa');
  const sara = riderIdOf('sara');

  if (ahmedTrip) {
    const pickup = destinationPoint(center, rng.range(60, 220), rng.range(0, 360));
    const booking: BookingRecord = {
      id: SEED_IDS.bookings.confirmed,
      tripId: ahmedTrip.id,
      driverId: ahmed,
      riderId: me,
      seats: 1,
      pickup: { label: areaNameAt(ctx, pickup), location: pickup },
      status: 'confirmed',
      agreedPrice: { amount: 3000, currency: 'IQD', per: 'seat', agreedAt: ctx.nowIso(-1080 * MINUTE) },
      threadId: SEED_IDS.threads.ahmed,
      createdAt: ctx.nowIso(-1200 * MINUTE),
      updatedAt: ctx.nowIso(-1080 * MINUTE),
    };
    ctx.db.bookings[booking.id] = booking;

    const homeArea = ctx.db.drivers[ahmed]?.bases.find((b) => b.kind === 'home')?.areaName ?? { k: 'demo.area.center' };
    const chat = new ChatWriter(
      ctx,
      newThread(ctx, { id: SEED_IDS.threads.ahmed, kind: 'direct', participantIds: [me, ahmed], tripId: ahmedTrip.id, bookingId: booking.id }, 1206),
    );
    chat.text(1205, me, { k: 'demo.seed.askSeat' });
    chat.text(1203, ahmed, { k: 'demo.seed.driverYes', p: { area: localParam(ctx, homeArea) } });
    chat.system(1200, 'system.bookingRequested', { seats: 1 }, { name: me });
    chat.system(1190, 'system.bookingConfirmed', undefined, { name: ahmed });
    chat.add(1140, {
      senderId: ahmed,
      kind: 'price_offer',
      priceOffer: { amount: 3000, currency: 'IQD', per: 'seat', status: 'accepted', bookingId: booking.id, respondedAt: ctx.nowIso(-1080 * MINUTE) },
    });
    chat.system(1080, 'system.priceAgreed', { amount: 3000, per: 'seat', currency: 'IQD' });
    chat.readUpTo(me, 1080);
    // One unread message, so the inbox shows a badge.
    chat.text(1075, ahmed, { k: 'demo.seed.seeYouTomorrow' });

    const group = new ChatWriter(
      ctx,
      newThread(ctx, { id: SEED_IDS.threads.tripGroup, kind: 'trip_group', participantIds: [ahmed, sara, me], tripId: ahmedTrip.id }, 1490),
    );
    ahmedTrip.groupThreadId = SEED_IDS.threads.tripGroup;
    group.system(1490, 'system.riderJoined', undefined, { name: sara });
    group.system(1190, 'system.riderJoined', undefined, { name: me });
    group.text(1185, ahmed, { k: 'demo.seed.groupWelcome' });
    group.text(1180, sara, { k: 'demo.seed.groupThanks' });
    group.readUpTo(me, 1180);
    group.readUpTo(ahmed, 1180);
  }

  if (mustafaTrip) {
    const pickup = destinationPoint(center, rng.range(100, 300), rng.range(0, 360));
    const booking: BookingRecord = {
      id: SEED_IDS.bookings.requested,
      tripId: mustafaTrip.id,
      driverId: mustafa,
      riderId: me,
      seats: 2,
      pickup: { label: areaNameAt(ctx, pickup), location: pickup },
      status: 'requested',
      threadId: SEED_IDS.threads.mustafa,
      createdAt: ctx.nowIso(-25 * MINUTE),
      updatedAt: ctx.nowIso(-25 * MINUTE),
    };
    ctx.db.bookings[booking.id] = booking;
    const chat = new ChatWriter(
      ctx,
      newThread(ctx, { id: SEED_IDS.threads.mustafa, kind: 'direct', participantIds: [me, mustafa], tripId: mustafaTrip.id, bookingId: booking.id }, 27),
    );
    chat.text(26, me, { k: 'demo.seed.bookedEvening' });
    chat.system(25, 'system.bookingRequested', { seats: 2 }, { name: me });
    chat.text(20, mustafa, { k: 'demo.seed.willConfirm' });
    chat.readUpTo(me, 20);
  }
}

// ---------------------------------------------------------------------------
// Reports, traffic, reviews
// ---------------------------------------------------------------------------

function pickReportType(rng: Rng): ReportType | undefined {
  return pickWeighted(rng, ENABLED_REPORT_TYPES, (t) => REPORT_WEIGHTS[t]);
}

function reportNote(subtype: ReportSubtype): LocalString | undefined {
  if (subtype === 'closure_lane' || subtype === 'accident_minor') return { k: 'demo.reportNote.laneBlocked' };
  if (subtype === 'checkpoint_slow' || subtype === 'traffic_heavy') return { k: 'demo.reportNote.slow' };
  return undefined;
}

function seedReports(ctx: MockContext, rng: Rng, center: LatLng): void {
  const spots = roadSpots(ctx, center, ROAD_RADIUS_M);
  const taken: LatLng[] = [];
  const others = simulatedUserIds(ctx);
  const make = (id: ID, type: ReportType, subtype: ReportSubtype, reporterId: ID, ageMin: number, votes: number[]) => {
    const spot = pickSpot(rng, spots, center, taken);
    taken.push(spot.point);
    const createdAt = ctx.now() - ageMin * MINUTE;
    const record: ReportRecord = {
      id,
      type,
      subtype,
      location: spot.point,
      heading: Math.round(((spot.heading % 360) + 360) % 360),
      roadName: spot.road.name || undefined,
      note: rng.chance(0.5) ? reportNote(subtype) : undefined,
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: new Date(createdAt + REPORT_LIFETIME_MIN[type] * MINUTE).toISOString(),
      lastConfirmedAt: votes[0] > 0 ? new Date(createdAt + (ageMin / 2) * MINUTE).toISOString() : undefined,
      reporterId,
      stillThereCount: votes[0],
      notThereCount: votes[1],
      thanksCount: votes[2],
      votes: {},
      thankedBy: [],
    };
    ctx.db.reports[id] = record;
  };
  for (let n = 1; n <= 9; n++) {
    const type = pickReportType(rng);
    if (!type) return;
    const lifetime = REPORT_LIFETIME_MIN[type];
    make(`rep-seed-${n}`, type, rng.pick(REPORT_SUBTYPES[type]), rng.pick(others), rng.range(2, Math.min(lifetime * 0.6, 50)), [
      rng.int(0, 6),
      rng.int(0, 1),
      rng.int(0, 4),
    ]);
  }
  // My own report, so "Remove" and my reputation can be tried.
  const mineType = (['hazard', 'traffic', 'accident', 'closure', 'checkpoint', 'police'] as const).find((t) =>
    ENABLED_REPORT_TYPES.includes(t),
  );
  if (mineType) {
    const subtype: ReportSubtype = mineType === 'hazard' ? 'hazard_pothole' : REPORT_SUBTYPES[mineType][0];
    make(SEED_IDS.myReport, mineType, subtype, DEMO_USER_ID, 12, [2, 0, 1]);
  }
}

function trafficSegment(ctx: MockContext, rng: Rng, road: SeedRoad, center: LatLng, severity: TrafficSeverity, id: ID) {
  const line = densifyLine(road.line, 100);
  const length = lineLengthM(line);
  const nearest = nearestOnLine(line, center).alongM;
  const middle = Math.min(length, Math.max(0, nearest + rng.range(-1800, 1800)));
  const geometry = sliceLine(line, Math.max(0, middle - rng.range(200, 600)), Math.min(length, middle + rng.range(400, 900)));
  const meters = lineLengthM(geometry);
  const speedKmh = SEVERITY_SPEED_KMH[severity];
  const delayS = Math.round(meters / (speedKmh / 3.6) - meters / (FREE_FLOW_KMH / 3.6));
  ctx.db.traffic[id] = {
    id,
    severity,
    geometry,
    speedKmh,
    delayS: Math.max(0, delayS),
    updatedAt: ctx.nowIso(-rng.int(1, 8) * MINUTE),
  };
}

export function seedTraffic(ctx: MockContext, rng: Rng, center: LatLng): void {
  const roads = (ctx.db.seed?.roads ?? []).filter((r) => r.line.length >= 2 && nearestOnLine(r.line, center).offsetM <= ROAD_RADIUS_M);
  if (!roads.length) return;
  const order = rng.shuffle(roads);
  (['heavy', 'moderate', 'standstill'] as const).forEach((severity, i) => {
    trafficSegment(ctx, rng, order[i % order.length], center, severity, `traffic-${i + 1}-${ctx.db.seed?.date ?? ''}`);
  });
}

function seedReviews(ctx: MockContext, rng: Rng): void {
  const riders = RIDER_DEFS.map((r) => riderIdOf(r.key));
  for (const def of DRIVER_DEFS) {
    if (def.rating === null) continue;
    const count = rng.int(2, 4);
    for (let j = 1; j <= count; j++) {
      const id = `rv-${def.key}-${j}`;
      ctx.db.reviews[id] = {
        id,
        bookingId: `bk-hist-${def.key}-${j}`,
        authorId: rng.pick(riders),
        subjectId: driverIdOf(def.key),
        stars: rng.pick([5, 5, 5, 4, 4]),
        comment: { k: rng.pick(DRIVER_REVIEWS) },
        createdAt: ctx.nowIso(-rng.int(1, 60) * DAY),
      };
    }
  }
  ['ahmed', 'karwan'].forEach((key, j) => {
    const id = `rv-me-${j + 1}`;
    ctx.db.reviews[id] = {
      id,
      bookingId: `bk-hist-me-${j + 1}`,
      authorId: driverIdOf(key),
      subjectId: DEMO_USER_ID,
      stars: 5,
      comment: { k: 'demo.review.goodRider' },
      createdAt: ctx.nowIso(-(j * 9 + 4) * DAY),
    };
  });
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/** Users who are not part of the simulation (the demo user and real sign-ups) and their sessions. */
function keptAccounts(db: Db): Pick<Db, 'users' | 'sessions'> {
  const users = Object.fromEntries(
    Object.entries(db.users)
      .filter(([, u]) => u.persona === 'me' || u.persona === 'account')
      .map(([id, u]) => [id, { ...u, blocked: [] as ID[] }]),
  );
  const sessions = Object.fromEntries(Object.entries(db.sessions).filter(([, s]) => users[s.userId]));
  return { users, sessions };
}

/**
 * Builds a fresh demo world around `center`. With `keepAccounts` the demo user (with their profile
 * edits) and real sign-ups stay signed in; everything else is replaced.
 */
export function seedWorld(ctx: MockContext, center: LatLng, opts: { keepAccounts?: boolean } = {}): void {
  const kept = opts.keepAccounts ? keptAccounts(ctx.db) : null;
  ctx.db = emptyDb();
  if (kept) {
    Object.assign(ctx.db.users, kept.users);
    Object.assign(ctx.db.sessions, kept.sessions);
  }
  if (ctx.userId && !ctx.db.users[ctx.userId]) ctx.userId = null;
  const c = { latitude: center.latitude, longitude: center.longitude };
  const rng = rngFor(ctx.seed, 'world', c.latitude.toFixed(3), c.longitude.toFixed(3));
  const city = nearestCity(c, CITY_RADIUS_M);
  ctx.db.seed = {
    center: c,
    at: ctx.nowIso(),
    date: ctx.today(),
    cityKey: city?.key,
    plateProvince: (city ?? nearestCity(c))?.plateProvince ?? CITIES[0].plateProvince,
    areas: seedAreas(c, city),
    roads: seedRoads(c, city, rng),
    touched: false,
  };
  seedPeople(ctx, rng);
  seedDrivers(ctx, rng, c);
  const trips = addSeededTrips(ctx, rng, { firstSeed: true });
  seedRiderBookings(ctx, rng, trips);
  seedMyRides(ctx, rng, c);
  seedReports(ctx, rng, c);
  seedTraffic(ctx, rng, c);
  seedReviews(ctx, rng);
  ctx.persist();
}

/** A simulated person reports something on a road near `center` (ambient simulation, top-ups). */
export function spawnReport(ctx: MockContext, rng: Rng, center: LatLng): ReportRecord | null {
  const type = pickReportType(rng);
  const reporters = simulatedUserIds(ctx);
  if (!type || !reporters.length) return null;
  const spot = pickSpot(rng, roadSpots(ctx, center, 3500), center, []);
  const subtype = rng.pick(REPORT_SUBTYPES[type]);
  return insertReport(ctx, {
    type,
    subtype,
    location: spot.point,
    heading: Math.round(((spot.heading % 360) + 360) % 360),
    note: rng.chance(0.3) ? reportNote(subtype) : undefined,
    reporterId: rng.pick(reporters),
    roadName: spot.road.name || undefined,
  });
}

/**
 * Keeps a stored world current on later days: simulated drivers finish past trips and post the next
 * days' trips, my repeating trips continue, and the map gets fresh reports and traffic.
 */
export function topUpWorld(ctx: MockContext): void {
  const seed = ctx.db.seed;
  if (!seed) return;
  const now = ctx.now();
  const rng = rngFor(ctx.seed, 'top-up', ctx.today(), Math.floor(now / HOUR));
  for (const trip of Object.values(ctx.db.trips)) {
    if (ctx.user(trip.driverId)?.persona !== 'driver') continue;
    const stale =
      (trip.status === 'scheduled' && tripLeavesBy(trip) + 2 * HOUR < now) ||
      (trip.status === 'in_progress' && !ctx.live.has(trip.id) && Date.parse(trip.startedAt ?? trip.createdAt) + 3 * HOUR < now);
    if (stale) completeTripRecord(ctx, trip);
  }
  addSeededTrips(ctx, rng, { firstSeed: false });
  // Repeating trips of real drivers (the demo user) continue into the new days.
  const latestOfSeries = new Map<ID, TripRecord>();
  for (const trip of Object.values(ctx.db.trips)) {
    if (!trip.seriesId || ctx.user(trip.driverId)?.persona === 'driver' || trip.status === 'cancelled') continue;
    const latest = latestOfSeries.get(trip.seriesId);
    if (!latest || latest.date < trip.date) latestOfSeries.set(trip.seriesId, trip);
  }
  for (const trip of latestOfSeries.values()) extendSeries(ctx, trip, () => newId('trip'));
  const active = Object.values(ctx.db.reports).filter((r) => isReportActive(r, now)).length;
  for (let i = active; i < 6; i++) spawnReport(ctx, rng, seed.center);
  if (!Object.values(ctx.db.traffic).some((t) => now - Date.parse(t.updatedAt) < 6 * HOUR)) {
    ctx.db.traffic = {};
    seedTraffic(ctx, rng, seed.center);
  }
  ctx.persist();
}

/**
 * Makes the demo user a verified driver (web `?driver=1`): car, home/work bases, two trips tomorrow,
 * two rider requests and one confirmed rider, with their chats. Keeps an existing driver profile.
 */
export function seedMyDriverProfile(ctx: MockContext): void {
  const me = ctx.db.users[DEMO_USER_ID];
  const seed = ctx.db.seed;
  if (!me || !seed) return;
  const rng = rngFor(ctx.seed, 'my-driver', seed.date);
  if (!ctx.db.drivers[me.id]) {
    const home = destinationPoint(seed.center, rng.range(300, 900), rng.range(0, 360));
    const workAreas = seed.areas.filter((a) => {
      const d = distanceM(home, a.location);
      return d >= 3000 && d <= 9000;
    });
    const work = workAreas.length
      ? destinationPoint(rng.pick(workAreas).location, rng.range(50, 250), rng.range(0, 360))
      : destinationPoint(home, rng.range(4000, 6500), rng.range(0, 360));
    ctx.db.drivers[me.id] = {
      userId: me.id,
      vehicle: {
        make: 'Toyota',
        model: 'Corolla',
        color: 'white',
        year: 2021,
        plate: `${seed.plateProvince} 482913`,
        seats: 4,
        hasAirConditioning: true,
      },
      bases: [
        { kind: 'home', exact: home, areaName: areaNameAt(ctx, home) },
        { kind: 'work', exact: work, areaName: areaNameAt(ctx, work) },
      ],
      verification: 'verified',
      bio: { k: 'demo.bio.commute' },
      completedTrips: 38,
      reliability: 0.98,
      responseMinutes: 4,
      preferences: { smokingAllowed: false, luggageOk: true, note: { k: 'demo.note.quiet' } },
      createdAt: ctx.nowIso(-200 * DAY),
    };
  }
  const driver = ctx.db.drivers[me.id];
  const home = driver.bases.find((b) => b.kind === 'home') ?? driver.bases[0];
  const work = driver.bases.find((b) => b.kind === 'work') ?? driver.bases[0];
  const tomorrow = addDays(ctx.today(), 1);
  const ids = SEED_IDS.myDriver;
  const addTrip = (id: ID, time: string, from: BaseRecord, to: BaseRecord, series: string) => {
    if (ctx.db.trips[id]) return ctx.db.trips[id];
    const trip: TripRecord = {
      id,
      driverId: me.id,
      date: tomorrow,
      departureTime: time,
      flexMinutes: 10,
      from: baseEndpoint(from),
      to: baseEndpoint(to),
      seatsTotal: Math.min(4, driver.vehicle.seats),
      status: 'scheduled',
      repeatWeekdays: [0, 1, 2, 3, 4],
      seriesId: series,
      createdAt: ctx.nowIso(-26 * HOUR),
    };
    ctx.db.trips[id] = trip;
    return trip;
  };
  const am = addTrip(ids.tomorrowMorning, '07:45', home, work, 'series-me-am');
  const pm = addTrip(ids.tomorrowEvening, '16:30', work, home, 'series-me-pm');

  const request = (
    bookingId: ID,
    riderKey: string,
    trip: TripRecord,
    seats: number,
    near: BaseRecord,
    status: 'requested' | 'confirmed',
    opening: SystemKey,
    minutesAgo: number,
  ) => {
    if (ctx.db.bookings[bookingId]) return;
    const riderId = riderIdOf(riderKey);
    const pickup = destinationPoint(near.exact, rng.range(400, 1200), rng.range(0, 360));
    const threadId = `th-${riderKey}-me`;
    const booking: BookingRecord = {
      id: bookingId,
      tripId: trip.id,
      driverId: me.id,
      riderId,
      seats,
      pickup: { label: areaNameAt(ctx, pickup), location: pickup },
      status,
      threadId,
      createdAt: ctx.nowIso(-minutesAgo * MINUTE),
      updatedAt: ctx.nowIso(-minutesAgo * MINUTE),
    };
    ctx.db.bookings[booking.id] = booking;
    const chat = new ChatWriter(
      ctx,
      newThread(ctx, { id: threadId, kind: 'direct', participantIds: [riderId, me.id], tripId: trip.id, bookingId }, minutesAgo + 2),
    );
    chat.text(minutesAgo + 1, riderId, { k: opening });
    chat.system(minutesAgo, 'system.bookingRequested', { seats }, { name: riderId });
    if (status === 'confirmed') {
      chat.system(minutesAgo - 30, 'system.bookingConfirmed', undefined, { name: me.id });
      chat.readUpTo(me.id, minutesAgo - 30);
      chat.text(minutesAgo - 32, riderId, { k: 'demo.seed.riderAccepted' });
      chat.readUpTo(me.id, minutesAgo - 32);
      const groupId = `th-${trip.id}`;
      const group =
        trip.groupThreadId && ctx.db.threads[trip.groupThreadId]
          ? null
          : new ChatWriter(ctx, newThread(ctx, { id: groupId, kind: 'trip_group', participantIds: [me.id, riderId], tripId: trip.id }, minutesAgo - 30));
      if (group) {
        trip.groupThreadId = groupId;
        group.system(minutesAgo - 30, 'system.riderJoined', undefined, { name: riderId });
        group.readUpTo(me.id, minutesAgo - 30);
      }
    }
  };
  request(ids.confirmed, 'bilal', am, 1, home, 'confirmed', 'demo.seed.riderAsk', 300);
  request(ids.requests[0], 'hawre', am, 1, home, 'requested', 'demo.seed.riderAsk', 42);
  request(ids.requests[1], 'maryam', pm, 2, work, 'requested', 'demo.seed.bookedEvening', 15);
  ctx.touch();
  emitMe(ctx, me.id);
}
