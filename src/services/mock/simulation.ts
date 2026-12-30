/**
 * The demo's simulated people (SPEC §8): drivers accept or decline my requests after 2–6 s (80 % accept),
 * reply in chat in my language, take or counter price offers; riders ask for seats on my trips; my
 * driver documents get verified; nearby users drift, new reports and traffic appear while the map is
 * open; and "Simulate trip day" drives my booked driver to my pickup and on to the destination.
 *
 * Timers run on `ctx.scheduler`, so they pause in the background. Driver decisions are derived from the
 * backend seed and the trip/rider ids (not call order), so tests and demos are reproducible.
 */
import { bearingDeg, destinationPoint, lineLengthM, pointAlong } from '@/utils/geo';
import { newId } from '@/utils/id';
import { baghdadParts } from '@/utils/time';

import { ServiceError } from '../contracts';
import { isReportActive } from '../rules/reports';
import type { ID, LatLng, LiveTripState, PriceOffer } from '../types';
import type { MockContext, SimulationHooks } from './context';
import type { BookingRecord, LocalString, MessageRecord, SystemKey, ThreadRecord, UserRecord } from './db';
import { normalizeForSearch } from './geocoding';
import {
  acceptOffer,
  addMessage,
  bookingThread,
  completeTripRecord,
  confirmBooking,
  declineBooking,
  declineOffer,
  emitBooking,
  emitMe,
  markThreadRead,
  pickUpRecord,
  postSystem,
  startTripRecord,
} from './ops';
import { areaNameAt } from './places';
import { PRESENCE_DRIFT_MS, type PresenceSim } from './presence';
import { rngFor } from './random';
import { driveGeometry } from './routing';
import { recordVote } from './reports';
import { simulatedUserIds, spawnReport, topUpWorld } from './seed';
import { isBookable } from './trips';
import { seatsLeft, trafficView } from './views';

export const REPLY_MIN_MS = 2000;
export const REPLY_MAX_MS = 6000;
export const ACCEPT_RATE = 0.8;
export const VERIFY_AFTER_MS = 5000;
/** Drivers accept offers of at least this much per seat and otherwise counter with COUNTER_IQD. */
export const MIN_OFFER_IQD = 2000;
export const COUNTER_IQD = 3000;
/** Simulated riders accept a driver's offer up to this much per seat. */
const RIDER_MAX_IQD = 4000;
/** Rough rate for USD offers (2026). */
const IQD_PER_USD = 1300;
const TYPING_LEAD_MS = 1500;

const NEW_REPORT_MS = 90_000;
const SWEEP_MS = 30_000;
const TRAFFIC_MS = 60_000;
const CONFIRM_MS = 120_000;
const MAX_AMBIENT_REPORTS = 25;
const LIVE_TICK_MS = 1000;
/** The simulated drive to my pickup and the ride itself take about this long. */
const LIVE_LEG_S = 60;
const WAIT_AT_PICKUP_MS = 15_000;

type ReplyKey = Extract<SystemKey, `demo.reply.${string}` | `demo.seed.${string}`>;

interface ReplyRule {
  reply: ReplyKey;
  /** What a simulated rider says instead (when the driver's reply would not fit). */
  riderReply?: ReplyKey;
  words: string[];
}

/** Words that pick a reply, first match wins (folded like search text, so spelling variants match). */
const RAW_REPLY_RULES: readonly ReplyRule[] = [
  {
    reply: 'demo.reply.outside',
    words: ['outside', "i'm here", 'im here', 'i am here', 'arrived', 'برا', 'بره', 'بالخارج', 'وصلت', 'انا هنا', 'دەرەوە', 'گەیشتم', 'لێرەم'],
  },
  {
    reply: 'demo.reply.late',
    words: ['late', 'minutes', 'mins', 'delay', 'wait for me', 'تأخرت', 'متأخر', 'دقائق', 'دقايق', 'انتظرني', 'دواکەوتم', 'خولەک', 'چاوەڕێم'],
  },
  {
    reply: 'demo.reply.onMyWay',
    words: ['on my way', 'coming', 'omw', 'leaving now', 'بالطريق', 'جاي', 'جاية', 'قادم', 'طالع', 'لە ڕێگام', 'لەڕێگام', 'دێم', 'بەڕێوەم'],
  },
  {
    reply: 'demo.reply.whereExactly',
    riderReply: 'demo.seed.riderAsk',
    words: ['where', 'pickup point', 'which place', 'وين', 'أين', 'اين', 'مكان', 'موقع', 'کوێ', 'لەکوێ', 'شوێن'],
  },
  {
    reply: 'demo.reply.price',
    words: ['price', 'cost', 'how much', 'fare', 'pay', 'iqd', 'dinar', 'سعر', 'بكم', 'شكد', 'كم', 'أجرة', 'اجرة', 'دينار', 'نرخ', 'چەند', 'پارە', 'کرێ', 'دینار'],
  },
  {
    reply: 'demo.reply.thanks',
    words: ['thank', 'thanks', 'thx', 'appreciate', 'شكرا', 'مشكور', 'تسلم', 'سوپاس', 'دەستخۆش'],
  },
  {
    reply: 'demo.reply.greeting',
    words: ['hello', 'hi', 'hey', 'salam', 'good morning', 'good evening', 'مرحبا', 'السلام', 'سلام', 'هلو', 'هلا', 'صباح الخير', 'مساء الخير', 'سڵاو', 'سلاو', 'بەیانی باش', 'ئێوارە باش'],
  },
];

const REPLY_RULES: readonly ReplyRule[] = RAW_REPLY_RULES.map((rule) => ({
  ...rule,
  words: rule.words.map(normalizeForSearch).filter(Boolean),
}));

const GENERIC_REPLIES: readonly ReplyKey[] = ['demo.reply.generic1', 'demo.reply.generic2', 'demo.reply.generic3'];

/** Picks a canned reply for a message (keyword match in any of the three languages). */
export function replyKeyFor(text: string, role: 'driver' | 'rider', pickGeneric: () => number): ReplyKey {
  const normalized = normalizeForSearch(text);
  const words = normalized.split(' ');
  const padded = ` ${normalized} `;
  for (const rule of REPLY_RULES) {
    const hit = rule.words.some((w) =>
      w.includes(' ') ? padded.includes(` ${w} `) : words.some((x) => x === w || (w.length >= 4 && x.startsWith(w))),
    );
    if (hit) return role === 'rider' && rule.riderReply ? rule.riderReply : rule.reply;
  }
  return GENERIC_REPLIES[Math.floor(pickGeneric() * GENERIC_REPLIES.length) % GENERIC_REPLIES.length];
}

const isSimulated = (user: UserRecord | undefined): user is UserRecord =>
  user?.persona === 'driver' || user?.persona === 'rider';

/**
 * A simulated driver's answer to a ride request: after 2–6 s, accepted 80 % of the time. Stable for a
 * backend seed, trip, rider and attempt (the n-th request of that rider for that trip).
 */
export function simulatedDecision(seed: number, tripId: ID, riderId: ID, attempt: number): { delayMs: number; accept: boolean } {
  const rng = rngFor(seed, 'decision', tripId, riderId, attempt);
  const delayMs = rng.range(REPLY_MIN_MS, REPLY_MAX_MS);
  return { delayMs, accept: rng.chance(ACCEPT_RATE) };
}

function perSeatIqd(offer: PriceOffer, seats: number): number {
  const iqd = offer.currency === 'USD' ? offer.amount * IQD_PER_USD : offer.amount;
  return offer.per === 'trip' ? iqd / Math.max(1, seats) : iqd;
}

export interface Simulation {
  hooks: SimulationHooks;
  /** Ambient timers (presence, reports, traffic) while someone listens to realtime. */
  startAmbient(): void;
  stopAmbient(): void;
  /** Re-arms timers that were pending when the app closed (decisions, verification, live trips). */
  resumePending(): void;
  simulateTripDay(bookingId: ID): Promise<void>;
  /** Stops every timer (demo reset / re-seed). */
  reset(): void;
}

export function createSimulation(ctx: MockContext, deps: { presence: PresenceSim }): Simulation {
  const { presence } = deps;
  const decisions = new Map<ID, () => void>();
  const replies = new Map<ID, () => void>();
  const verifications = new Map<ID, () => void>();
  const liveRuns = new Map<ID, () => void>();
  let ambient: (() => void)[] = [];
  let lastTopUp = '';

  // --- helpers -----------------------------------------------------------------------------------

  function typing(threadId: ID, userId: ID, isTyping: boolean): void {
    const thread = ctx.db.threads[threadId];
    if (thread && ctx.userId && thread.participantIds.includes(ctx.userId)) {
      ctx.emit({ type: 'typing', threadId, userId, isTyping });
    }
  }

  function say(threadId: ID, senderId: ID, text: LocalString): MessageRecord | undefined {
    const thread = ctx.db.threads[threadId];
    if (!thread || !thread.participantIds.includes(senderId)) return undefined;
    typing(threadId, senderId, false);
    return addMessage(ctx, { threadId, senderId, kind: 'text', text });
  }

  /** Shows "typing…" shortly before `delayMs`. */
  function typeBefore(threadId: ID, userId: ID, delayMs: number): void {
    ctx.scheduler.after(Math.max(0, delayMs - TYPING_LEAD_MS), () => typing(threadId, userId, true));
  }

  // --- booking decisions (simulated drivers) ----------------------------------------------------

  function decisionFor(b: BookingRecord): { delayMs: number; accept: boolean } {
    const attempt = Object.values(ctx.db.bookings).filter(
      (x) => x.tripId === b.tripId && x.riderId === b.riderId && Date.parse(x.createdAt) < Date.parse(b.createdAt),
    ).length;
    return simulatedDecision(ctx.seed, b.tripId, b.riderId, attempt);
  }

  function scheduleDecision(bookingId: ID, resume: boolean): void {
    const b = ctx.db.bookings[bookingId];
    if (!b || b.status !== 'requested' || decisions.has(b.id) || !isSimulated(ctx.user(b.driverId))) return;
    if (resume && !b.decisionDueAt) return;
    const { delayMs, accept } = decisionFor(b);
    let wait = delayMs;
    if (resume && b.decisionDueAt) wait = Math.max(0, Date.parse(b.decisionDueAt) - ctx.now());
    else {
      b.decisionDueAt = ctx.nowIso(delayMs);
      ctx.persist();
    }
    if (b.threadId) typeBefore(b.threadId, b.driverId, wait);
    decisions.set(
      b.id,
      ctx.scheduler.after(wait, () => {
        decisions.delete(b.id);
        decide(b.id, accept);
      }),
    );
  }

  function decide(bookingId: ID, accept: boolean): void {
    const b = ctx.db.bookings[bookingId];
    if (!b || b.status !== 'requested') return;
    const trip = ctx.db.trips[b.tripId];
    const thread = bookingThread(ctx, b);
    markThreadRead(ctx, thread, b.driverId);
    if (accept && trip && trip.status === 'scheduled' && seatsLeft(ctx, trip) >= b.seats) {
      confirmBooking(ctx, b);
      say(thread.id, b.driverId, { k: 'demo.reply.bookingAccepted' });
    } else {
      declineBooking(ctx, b);
      say(thread.id, b.driverId, { k: 'demo.reply.bookingDeclined' });
    }
  }

  // --- chat replies ------------------------------------------------------------------------------

  /** Who answers my message in this thread (a simulated person), if anyone. */
  function responderFor(thread: ThreadRecord, me: UserRecord): ID | undefined {
    const others = thread.participantIds.filter((id) => id !== me.id);
    if (thread.kind === 'direct') {
      const other = ctx.user(others[0]);
      if (!isSimulated(other) || other.blocked.includes(me.id) || me.blocked.includes(other.id)) return undefined;
      return other.id;
    }
    const trip = thread.tripId ? ctx.db.trips[thread.tripId] : undefined;
    const rng = rngFor(ctx.seed, 'group', thread.id, Object.keys(ctx.db.messages).length);
    if (trip && trip.driverId !== me.id) {
      return isSimulated(ctx.user(trip.driverId)) && rng.chance(0.6) ? trip.driverId : undefined;
    }
    const riders = others.filter((id) => isSimulated(ctx.user(id)));
    return riders.length && rng.chance(0.5) ? rng.pick(riders) : undefined;
  }

  function onMessageSent(messageId: ID): void {
    const m = ctx.db.messages[messageId];
    const me = ctx.user(ctx.userId);
    if (!m || !me || m.senderId !== me.id) return;
    const thread = ctx.db.threads[m.threadId];
    if (!thread || replies.has(thread.id)) return;
    const responderId = responderFor(thread, me);
    if (!responderId) return;
    const delay = ctx.rng.range(REPLY_MIN_MS, REPLY_MAX_MS);
    // Seen first, then typing, then the answer.
    ctx.scheduler.after(Math.min(1000, delay / 3), () => {
      const t = ctx.db.threads[thread.id];
      if (t?.participantIds.includes(responderId)) markThreadRead(ctx, t, responderId);
    });
    typeBefore(thread.id, responderId, delay);
    replies.set(
      thread.id,
      ctx.scheduler.after(delay, () => {
        replies.delete(thread.id);
        reply(thread.id, responderId);
      }),
    );
  }

  function reply(threadId: ID, responderId: ID): void {
    const thread = ctx.db.threads[threadId];
    const responder = ctx.user(responderId);
    if (!thread || !responder || !thread.participantIds.includes(responderId)) return;
    // Blocked (either way) while the answer was on its way: the direct chat stays quiet.
    const me = ctx.user(ctx.userId);
    if (thread.kind === 'direct' && me && (me.blocked.includes(responderId) || responder.blocked.includes(me.id))) {
      typing(threadId, responderId, false);
      return;
    }
    const messages = Object.values(ctx.db.messages)
      .filter((m) => m.threadId === threadId)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    let lastOwn = -1;
    messages.forEach((m, i) => {
      if (m.senderId === responderId) lastOwn = i;
    });
    const unanswered = messages.slice(lastOwn + 1).filter((m) => m.senderId !== 'system' && m.senderId !== responderId);
    const latest = unanswered[unanswered.length - 1];
    markThreadRead(ctx, thread, responderId);
    if (!latest) {
      typing(threadId, responderId, false);
      return;
    }
    const pendingOffer = [...unanswered].reverse().find((m) => m.priceOffer?.status === 'pending');
    if (pendingOffer) {
      answerOffer(thread, pendingOffer, responder);
      return;
    }
    if (latest.kind === 'location') {
      say(threadId, responderId, { k: 'demo.reply.locationReceived' });
      return;
    }
    const role = roleOf(responder, latest.senderId);
    const text = typeof latest.text === 'string' ? latest.text : ctx.text(latest.text ?? '', 'en');
    say(threadId, responderId, { k: replyKeyFor(text, role, () => ctx.rng.next()) });
  }

  /** Is the responder the driver or the rider in this conversation? */
  function roleOf(responder: UserRecord, otherId: ID | 'system'): 'driver' | 'rider' {
    if (responder.persona === 'rider') return 'rider';
    if (otherId !== 'system' && ctx.db.drivers[otherId] && !ctx.db.drivers[responder.id]) return 'rider';
    return 'driver';
  }

  function answerOffer(thread: ThreadRecord, message: MessageRecord, responder: UserRecord): void {
    const offer = message.priceOffer;
    if (!offer || offer.status !== 'pending') return;
    const booking = offer.bookingId ? ctx.db.bookings[offer.bookingId] : undefined;
    if (booking && booking.status !== 'requested' && booking.status !== 'confirmed') {
      declineOffer(ctx, message);
      say(thread.id, responder.id, { k: 'demo.reply.generic1' });
      return;
    }
    const isDriver = booking ? booking.driverId === responder.id : roleOf(responder, message.senderId) === 'driver';
    const price = perSeatIqd(offer, booking?.seats ?? 1);
    const fair = isDriver ? price >= MIN_OFFER_IQD : price <= RIDER_MAX_IQD;
    typing(thread.id, responder.id, false);
    if (fair) {
      acceptOffer(ctx, message);
      say(thread.id, responder.id, { k: isDriver ? 'demo.reply.offerAccepted' : 'demo.reply.riderOfferAccepted' });
      return;
    }
    declineOffer(ctx, message);
    say(thread.id, responder.id, { k: isDriver ? 'demo.reply.counterOffer' : 'demo.reply.riderCounter' });
    addMessage(ctx, {
      threadId: thread.id,
      senderId: responder.id,
      kind: 'price_offer',
      priceOffer: { amount: COUNTER_IQD, currency: 'IQD', per: 'seat', status: 'pending', bookingId: booking?.id },
    });
  }

  // --- my driver side ----------------------------------------------------------------------------

  function scheduleVerification(userId: ID): void {
    if (verifications.has(userId)) return;
    verifications.set(
      userId,
      ctx.scheduler.after(VERIFY_AFTER_MS, () => {
        verifications.delete(userId);
        const driver = ctx.db.drivers[userId];
        if (driver?.verification !== 'pending') return;
        driver.verification = 'verified';
        ctx.persist();
        emitMe(ctx, userId);
      }),
    );
  }

  /** A simulated rider thanks me after I accepted them. */
  function onBookingConfirmed(bookingId: ID, byUserId: ID): void {
    const b = ctx.db.bookings[bookingId];
    if (!b || b.driverId !== byUserId || !isSimulated(ctx.user(b.riderId))) return;
    const delay = ctx.rng.range(REPLY_MIN_MS, REPLY_MAX_MS);
    const thread = bookingThread(ctx, b);
    typeBefore(thread.id, b.riderId, delay);
    ctx.scheduler.after(delay, () => {
      const current = ctx.db.bookings[bookingId];
      if (current?.status === 'confirmed') say(thread.id, current.riderId, { k: 'demo.seed.riderAccepted' });
    });
  }

  /** Sometimes a simulated rider asks for a seat on a trip I just posted. */
  function onTripPosted(tripId: ID): void {
    const posted = ctx.db.trips[tripId];
    if (!posted) return;
    // Derived from the trip's driver, day and time (not its random id), so demos and tests repeat.
    const rng = rngFor(ctx.seed, 'trip-request', posted.driverId, posted.date, posted.departureTime);
    if (!rng.chance(0.7)) return;
    ctx.scheduler.after(rng.range(20_000, 40_000), () => {
      const trip = ctx.db.trips[tripId];
      if (!trip || !isBookable(ctx, trip) || seatsLeft(ctx, trip) < 1) return;
      const riders = Object.values(ctx.db.users).filter(
        (u) =>
          u.persona === 'rider' &&
          !Object.values(ctx.db.bookings).some((b) => b.tripId === trip.id && b.riderId === u.id),
      );
      if (!riders.length) return;
      const rider = rng.pick(riders);
      const pickup = destinationPoint(trip.from.location, rng.range(400, 1800), rng.range(0, 360));
      const now = ctx.nowIso();
      const booking: BookingRecord = {
        id: newId('bk'),
        tripId: trip.id,
        driverId: trip.driverId,
        riderId: rider.id,
        seats: 1,
        pickup: { label: areaNameAt(ctx, pickup), location: pickup },
        status: 'requested',
        createdAt: now,
        updatedAt: now,
      };
      ctx.db.bookings[booking.id] = booking;
      const thread = bookingThread(ctx, booking);
      addMessage(ctx, { threadId: thread.id, senderId: rider.id, kind: 'text', text: { k: 'demo.seed.riderAsk' } });
      postSystem(ctx, thread.id, 'system.bookingRequested', { seats: 1 }, { name: rider.id });
      emitBooking(ctx, booking);
    });
  }

  // --- ambient world ------------------------------------------------------------------------------

  function presenceTick(): void {
    if (!presence.hasCrowd) presence.ensure(ctx.db.seed?.center ?? ctx.defaultCenter);
    presence.step(PRESENCE_DRIFT_MS);
    ctx.emit({ type: 'presence.updated', users: presence.list() });
  }

  function reportTick(): void {
    const seed = ctx.db.seed;
    if (!seed) return;
    const active = Object.values(ctx.db.reports).filter((r) => isReportActive(r, ctx.now())).length;
    if (active >= MAX_AMBIENT_REPORTS) return;
    spawnReport(ctx, ctx.rng, presence.myLastShared?.location ?? seed.center);
  }

  function trafficTick(): void {
    const segments = Object.values(ctx.db.traffic);
    if (segments.length) {
      const order = ['moderate', 'heavy', 'standstill'] as const;
      for (const t of segments) {
        if (!ctx.rng.chance(0.3)) continue;
        const i = order.indexOf(t.severity);
        const next = order[Math.min(order.length - 1, Math.max(0, i + (ctx.rng.chance(0.5) ? 1 : -1)))];
        const ratio = { moderate: 28, heavy: 14, standstill: 4 }[next] / Math.max(1, t.speedKmh ?? 28);
        t.severity = next;
        t.speedKmh = Math.round((t.speedKmh ?? 28) * ratio);
        t.delayS = Math.round((t.delayS ?? 60) / Math.max(0.2, ratio));
        t.updatedAt = ctx.nowIso();
      }
      ctx.persist();
      ctx.emit({ type: 'traffic.updated', segments: segments.map(trafficView) });
    }
    if (ctx.today() !== lastTopUp) {
      lastTopUp = ctx.today();
      if (ctx.db.seed && ctx.db.seed.date !== lastTopUp) topUpWorld(ctx);
    }
  }

  /** Someone confirms one of my reports now and then (reputation +1). */
  function confirmMineTick(): void {
    const me = ctx.userId;
    if (!me) return;
    const mine = Object.values(ctx.db.reports).filter((r) => r.reporterId === me && isReportActive(r, ctx.now()));
    if (!mine.length || !ctx.rng.chance(0.5)) return;
    const report = ctx.rng.pick(mine);
    const voter = simulatedUserIds(ctx).find((id) => !report.votes[id]);
    if (!voter) return;
    recordVote(ctx, report, voter, 'still_there');
  }

  function startAmbient(): void {
    if (!ctx.ambient || ambient.length) return;
    ambient = [
      ctx.scheduler.every(PRESENCE_DRIFT_MS, presenceTick),
      ctx.scheduler.every(SWEEP_MS, () => {
        for (const r of Object.values(ctx.db.reports)) {
          if (!isReportActive(r, ctx.now())) {
            delete ctx.db.reports[r.id];
            ctx.emit({ type: 'report.removed', reportId: r.id });
            ctx.persist();
          }
        }
      }),
      ctx.scheduler.every(NEW_REPORT_MS, reportTick),
      ctx.scheduler.every(TRAFFIC_MS, trafficTick),
      ctx.scheduler.every(CONFIRM_MS, confirmMineTick),
    ];
  }

  function stopAmbient(): void {
    for (const cancel of ambient) cancel();
    ambient = [];
  }

  // --- trip day ------------------------------------------------------------------------------------

  function stopLive(tripId: ID): void {
    liveRuns.get(tripId)?.();
    liveRuns.delete(tripId);
  }

  function publish(state: LiveTripState): void {
    ctx.live.set(state.tripId, state);
    ctx.emit({ type: 'live.updated', state });
  }

  /** Drives along `approach` to the pickup, waits, then along `ride` to the destination. */
  function runLive(tripId: ID, bookingId: ID, approach: LatLng[], ride: LatLng[]): void {
    stopLive(tripId);
    const approachM = lineLengthM(approach);
    const rideM = lineLengthM(ride);
    const approachSpeed = Math.max(6, approachM / LIVE_LEG_S);
    const rideSpeed = Math.max(6, rideM / LIVE_LEG_S);
    let phase: 'approach' | 'waiting' | 'ride' | 'done' = 'approach';
    let along = 0;
    let waitedMs = 0;
    const at = (line: LatLng[], m: number) => {
      const location = pointAlong(line, m);
      const ahead = pointAlong(line, Math.min(lineLengthM(line), m + 15));
      return { location, heading: Math.round(((bearingDeg(location, ahead) % 360) + 360) % 360) };
    };
    const tick = () => {
      const trip = ctx.db.trips[tripId];
      const booking = ctx.db.bookings[bookingId];
      if (!trip || !booking || trip.status !== 'in_progress' || booking.status !== 'confirmed') {
        stopLive(tripId);
        return;
      }
      if (phase === 'approach') {
        along = Math.min(approachM, along + approachSpeed * (LIVE_TICK_MS / 1000));
        const p = at(approach, along);
        if (along >= approachM) {
          phase = 'waiting';
          publish({ tripId, phase: 'arrived_at_pickup', driverLocation: p.location, driverHeading: p.heading, etaToPickupS: 0, updatedAt: ctx.nowIso() });
          if (booking.threadId) say(booking.threadId, booking.driverId, { k: 'demo.reply.arrived' });
          return;
        }
        publish({
          tripId,
          phase: 'driver_en_route',
          driverLocation: p.location,
          driverHeading: p.heading,
          etaToPickupS: Math.round((approachM - along) / approachSpeed),
          updatedAt: ctx.nowIso(),
        });
      } else if (phase === 'waiting') {
        waitedMs += LIVE_TICK_MS;
        if (waitedMs < WAIT_AT_PICKUP_MS) return;
        phase = 'ride';
        along = 0;
        pickUpRecord(ctx, booking);
        const p = at(ride, 0);
        publish({ tripId, phase: 'on_board', driverLocation: p.location, driverHeading: p.heading, updatedAt: ctx.nowIso() });
      } else if (phase === 'ride') {
        along = Math.min(rideM, along + rideSpeed * (LIVE_TICK_MS / 1000));
        const p = at(ride, along);
        if (along >= rideM) {
          phase = 'done';
          completeTripRecord(ctx, trip);
          publish({ tripId, phase: 'completed', driverLocation: p.location, driverHeading: p.heading, updatedAt: ctx.nowIso() });
          stopLive(tripId);
          return;
        }
        publish({ tripId, phase: 'on_board', driverLocation: p.location, driverHeading: p.heading, updatedAt: ctx.nowIso() });
      }
    };
    const start = at(approach, 0);
    publish({
      tripId,
      phase: 'driver_en_route',
      driverLocation: start.location,
      driverHeading: start.heading,
      etaToPickupS: Math.round(approachM / approachSpeed),
      updatedAt: ctx.nowIso(),
    });
    liveRuns.set(tripId, ctx.scheduler.every(LIVE_TICK_MS, tick));
  }

  async function startLiveDrive(bookingId: ID): Promise<void> {
    const b = ctx.db.bookings[bookingId];
    const trip = b ? ctx.db.trips[b.tripId] : undefined;
    if (!b || !trip) return;
    const rng = rngFor(ctx.seed, 'live', trip.id, ctx.now());
    // The driver sets off 1.5–2.5 km from my pickup (their real start is only known as an area).
    const start = destinationPoint(b.pickup.location, rng.range(1500, 2500), rng.range(0, 360));
    const destination = b.dropoff?.location ?? trip.to.location;
    const [approach, ride] = await Promise.all([
      driveGeometry(ctx, start, b.pickup.location),
      driveGeometry(ctx, b.pickup.location, destination),
    ]);
    runLive(trip.id, b.id, approach, ride);
  }

  async function simulateTripDay(bookingId: ID): Promise<void> {
    const me = ctx.requireUser();
    const b = ctx.db.bookings[bookingId];
    if (!b || b.riderId !== me.id) throw new ServiceError('not_found', 'No such booking');
    if (b.status !== 'confirmed') throw new ServiceError('conflict', 'Only confirmed bookings can be simulated');
    const trip = ctx.db.trips[b.tripId];
    if (!trip) throw new ServiceError('not_found', 'No such trip');
    if (trip.driverId === me.id) throw new ServiceError('forbidden', 'You drive this trip');
    stopLive(trip.id);
    // Today, departing in a few minutes.
    const departure = baghdadParts(new Date(ctx.now() + 5 * 60_000));
    trip.date = departure.date;
    trip.departureTime = departure.time;
    trip.status = 'scheduled';
    delete trip.startedAt;
    delete trip.completedAt;
    ctx.touch();
    startTripRecord(ctx, trip);
    if (b.threadId) say(b.threadId, b.driverId, { k: 'demo.reply.onTheWay' });
    await startLiveDrive(b.id);
  }

  // --- resume & reset ----------------------------------------------------------------------------

  function resumePending(): void {
    for (const b of Object.values(ctx.db.bookings)) {
      if (b.status === 'requested' && b.decisionDueAt) scheduleDecision(b.id, true);
    }
    for (const driver of Object.values(ctx.db.drivers)) {
      if (driver.verification === 'pending' && !isSimulated(ctx.user(driver.userId))) scheduleVerification(driver.userId);
    }
    // A simulated drive that was running when the app closed starts again from the beginning.
    for (const trip of Object.values(ctx.db.trips)) {
      if (trip.status !== 'in_progress' || liveRuns.has(trip.id) || !isSimulated(ctx.user(trip.driverId))) continue;
      const mine = Object.values(ctx.db.bookings).find(
        (b) => b.tripId === trip.id && b.status === 'confirmed' && !isSimulated(ctx.user(b.riderId)) && !b.pickedUpAt,
      );
      if (mine && Date.parse(trip.startedAt ?? trip.createdAt) + 3 * 3_600_000 > ctx.now()) void startLiveDrive(mine.id);
    }
  }

  function reset(): void {
    ctx.scheduler.clear();
    decisions.clear();
    replies.clear();
    verifications.clear();
    liveRuns.clear();
    ctx.live.clear();
    ambient = [];
    lastTopUp = '';
    if (ctx.bus.size > 0) startAmbient();
  }

  const hooks: SimulationHooks = {
    bookingRequested: (bookingId) => scheduleDecision(bookingId, false),
    bookingConfirmed: onBookingConfirmed,
    messageSent: onMessageSent,
    verificationSubmitted: scheduleVerification,
    tripPosted: onTripPosted,
  };

  return { hooks, startAmbient, stopAmbient, resumePending, simulateTripDay, reset };
}
