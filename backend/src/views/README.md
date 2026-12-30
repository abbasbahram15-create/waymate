# Views and operations

`backend/src/views` turns database rows into the contract's objects (`src/services/types.ts`) **for one viewer**,
applying the privacy rules of the demo backend (`src/services/mock/views.ts`, SPEC §7). `backend/src/ops` holds the
writes that several services share (chats, booking and trip state changes, price offers, reputation, live
position), each sending the same realtime events as the demo backend (`src/services/mock/ops.ts`).

Import from the folder: `import { buildTrips } from '../views'`, `import { confirmBooking } from '../ops'`.

## Rules for callers

- **Views never check permissions.** A `build*` function answers for `viewerId` whatever ids it is given (except
  `buildVisibleReports`, `buildLiveTrips` and `buildEvents`, which filter). The handler decides first that the
  viewer may see the item: a party of the booking, a participant of the thread, not blocked, and so on.
- **Views never put private columns into other people's answers.** Phone numbers and saved places only come from
  `loadMeRow` / `buildMe` (owner only); exact base points only from `loadPrivateBases` / `buildMyDriverProfile`
  (owner only). Responses are built field by field, never spread from a row.
- **Batching:** every loader takes a list of ids and answers with a `Map` in one query. Every `build*` costs a
  constant number of queries for any number of ids (the counts are in the tables below; `test/views.test.ts`
  checks `buildEvents` and `buildBookingContexts`, which use most of the others, with growing batches). Ids that are not uuids are
  ignored (`uniqueIds`), so a malformed id simply is not in the answer.
- **Language:** names of areas, roads, "Deleted user" and the names inside system messages are in `ctx.lang`.
- **Time:** only `ctx.now()` / `ctx.nowIso()`; never `Date.now()` or SQL `now()`.
- **Ops do not check who may act** (the handler does: driver of the trip, rider of the booking, member of the
  chat, not blocked). They lock what they change (trip first, then its bookings; a thread's pending offers in id
  order), re-check the state under the lock and throw `conflict` when it changed. They emit `EventRef`s with
  `ctx.emit`; the request runner stores them at commit and `realtime.poll` builds them per reader with
  `buildEvents`.

## Views

### People (`people.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `nameOf(ctx, user, lang = ctx.lang): string` | The name a reader of `lang` sees: their-script spelling (`alt_names[lang]`) if given, else the typed name. | Deleted account: "Deleted user" in `lang`. |
| `shortNameOf(ctx, user, lang = ctx.lang): string` | First name for sentences (system messages). | Deleted account: "Deleted user" whole. |
| `publicProfile(ctx, user: UserRow): PublicProfile` | What anyone may see: name, alt names (en/ar/ckb, non-empty), avatar colour and photo (`avatarUrl`: see below), rating (1 decimal or null), driver badge, member since, languages, reputation. | Never phone or places (`UserRow` has neither). **Avatar URL:** the stored value is `avatar:<id>`; people get `<PUBLIC_URL>/v1/avatars/<id>` (`avatarPublicUrl`, the server's own address), never what a client typed. Anything else stored (a link or data from before) gives no `avatarUrl`. Deleted account: "Deleted user" in `ctx.lang`, no alt names, photo, rating or driver badge, no languages, reputation 0. |
| `firstNameProfile(ctx, user, seat): PublicProfile` | Riders of a trip as people not on it see them. | First name (in `ctx.lang`) and avatar colour only: no photo, no alt names, no rating, languages or reputation; `memberSince` is the booking's date. The id is the opaque `rider:<bookingId>` (`RIDER_HANDLE_PREFIX`), never the user id, so it cannot be looked up (`resolveUserRef` refuses it) and is only a list key. A deleted rider gets the same handle. A rider with several bookings on the trip shows once, under the oldest booking's handle. |
| `meView(ctx, me: MeRow): Me` | The signed-in user's own profile. | **Owner only**: phone, home/work places, `hasDriverProfile`. |
| `buildProfiles(ctx, ids): Promise<Map<ID, PublicProfile>>` | Public profiles by id (missing ids left out). 1 query. | As `publicProfile`. The caller hides people blocked either way where the product does. |
| `buildMe(ctx, userId): Promise<Me \| null>` | `Me` of `userId`; null when missing or deleted. | **Owner only**: call with the viewer's own id. |

### Drivers (`drivers.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `baseAreaName(ctx, base: BaseRow): string` | The driver's own area name, else the neighbourhood around the base's cell in `ctx.lang`. | Never more precise than a neighbourhood. |
| `publicBase(ctx, base): DriverBase` | `{ kind, areaName, approxCenter, approxRadiusM }`. | Centre of the 500 m grid cell (`PRIVACY_GRID_M.driverBase`), re-snapped; never the exact point. |
| `privateBase(ctx, base: PrivateBaseRow): DriverBasePrivate` | Public base plus `exact`. | **Owner only.** |
| `driverView(ctx, driver, user, bases, { showPlate }): DriverProfile` | A driver's public profile with vehicle, bases, verification, stats and preferences. `bases` are what the caller passes (`loadDriverData` leaves out the bases of drivers with `share_driver_area` off). | `plateMasked` always; full `plate` only when `showPlate` (the driver themself, or a rider of a `confirmed` booking). Deleted account: no bases, bio or note. |
| `DriverData`, `loadDriverData(ctx, ids, viewerId = ctx.viewerId): Promise<DriverData>` | Drivers, their user rows and public bases (3 queries). | Public columns only. A driver who turned "share my area" off (`users.share_driver_area = false`) has **no bases** here for anyone but themself (`viewerId`); `buildMyDriverProfile` always includes the owner's. Trips they post keep their endpoints as areas (`tripView`). |
| `driverViewFrom(ctx, data, driverId, { showPlate }): DriverProfile \| null` | `driverView` from loaded `DriverData`. | As `driverView`. |
| `buildDrivers(ctx, ids, { showPlate?: (id) => boolean }): Promise<Map<ID, DriverProfile>>` | Public driver profiles (people without a driver profile left out). 3 queries. | Plate hidden unless `showPlate(id)` says so (default: nowhere). |
| `buildMyDriverProfile(ctx, userId): Promise<MyDriverProfile \| null>` | `rides.getMyDriverProfile`: profile with plate, exact bases, plate. 4 queries. | **Owner only.** |

### Trips (`trips.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `TripExtras` | Seat holders, users and the driver's bases that `tripView` needs. | |
| `seatsBooked(seatHolders): number` | Seats held by confirmed, completed and no-show bookings. | |
| `isOnTrip(trip, seatHolders, viewerId): boolean` | The viewer is the driver or a rider holding a seat. | Decides full rider profiles, group chat and live position. |
| `tripView(ctx, trip, viewerId, extras): Trip` | A trip for one viewer. | Start (typed or base) and a home/work end only as area name (`ctx.lang`) + 500 m cell centre; the typed start label is never shown. Riders (confirmed and completed): full profiles for people on the trip, first names for everyone else. `groupThreadId` only for people on the trip. |
| `loadTripExtras(ctx, trips)` | Seat holders, rider rows, driver bases (3 queries). | |
| `tripViewsFromRows(ctx, viewerId, trips): Promise<Map<ID, Trip>>` | Views of trip rows already loaded. | As `tripView`. |
| `buildTrips(ctx, viewerId, ids): Promise<Map<ID, Trip>>` | Trips by id (missing left out). 4 queries. | As `tripView`. The caller hides trips of drivers blocked either way in searches. |

### Bookings (`bookings.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `seesExactPickup(booking, viewerId): boolean` | Rider always; driver once the booking holds a seat. | |
| `seesPlate(booking, viewerId): boolean` | The driver; the rider while the booking is `confirmed`. | |
| `bookingView(ctx, booking, viewerId): Booking` | A booking for one of its parties. | Pickup (and a drop-off with a point) exact only when `seesExactPickup`; otherwise area name in `ctx.lang` + 500 m cell centre. |
| `buildBookings(ctx, viewerId, ids): Promise<Map<ID, Booking>>` | Bookings by id. 1 query. | Caller checks the viewer is the rider or the driver. |
| `bookingContextsFromRows(ctx, viewerId, rows): Promise<Map<ID, BookingWithContext>>` | Booking + trip (as the viewer sees it) + driver + rider. 8 queries. | Driver plate per `seesPlate`; trip per `tripView`; rider as `publicProfile`. |
| `buildBookingContexts(ctx, viewerId, ids)` | Same from ids. 9 queries. | Caller checks the viewer is a party. |

### Reports (`reports.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `mutedReporterView(ctx, reporter: UserRow, viaReportId, mutedAt): PublicProfile` | The entry of a muted reporter in `profile.listBlocked`. | Opaque: id `reporter:<viaReportId>`, the alias and colour their reports show, no photo, no other names, no rating; `memberSince` is the date of the mute. `profile.listBlocked` leaves out mutes whose person has deleted their account, and account deletion removes the person's mutes both ways. |
| `reportView(ctx, report: ReportRow, viewerId): HazardReport` | A road report with the viewer's vote, thanks and `mine`; road name from the map in `ctx.lang`, else the stored one. | Reporter as public alias ("Noor H.") with reputation and avatar colour; `reporter.id` is the viewer's own id on their reports, else the handle `reporter:<reportId>`. Deleted reporter: "Deleted user", reputation 0. |
| `buildReports(ctx, viewerId, ids): Promise<Map<ID, HazardReport>>` | Reports by id whatever their state. 1 query. | Caller decides visibility. |
| `buildVisibleReports(ctx, viewerId, ids)` | Only reports the viewer may see now. 3 queries. | Not removed, not expired (`ctx.now()`), type enabled in `app_config`, reporter not blocked either way and not muted by the viewer (own reports always). |
| `isReportVisible(report, viewerId, nowMs, enabledTypes, hidden): boolean` | The rule above, for rows already loaded (area queries). `hidden` = `hiddenReporterIds`. | |
| `resolveUserRef(ctx, ref): Promise<ID>` | The user a block or user report names: a user id (lower-cased, not checked to exist), or a report handle → its reporter. 0–1 query. | A handle of a removed or unknown report: `not_found` ("Report is gone"); anything else that is not a uuid: `not_found` ("User not found"). The handler must never send the resolved id back to the client. `profile.block` turns a handle into a mute, not a block (`app.report_mutes`). |

### Reviews (`reviews.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `reviewView(ctx, review, author): Review` | A review with its author. | Author as `publicProfile`. |
| `reviewViewsFromRows(ctx, rows): Promise<Review[]>` | In the rows' order; reviews whose author row is gone left out. 1 query. | |
| `buildReviews(ctx, ids): Promise<Map<ID, Review>>` | Reviews by id. 2 queries. | |

### Chat (`chat.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `messageStatus(message, viewerId, participants): MessageStatus` | Per viewer: own message `read` once another participant read up to it, else `sent`; someone else's `read` once the viewer read up to it, else `delivered`; system `delivered`. | |
| `priceOfferView(json): PriceOffer \| undefined` | A stored offer, validated. | |
| `systemUserIds(messages): ID[]` | User ids named by system messages (to load them in the same batch). | |
| `messageView(ctx, message, viewerId, participants, users): ChatMessage` | A message for one participant. | Person params of system messages (`system_user_params`) become first names in `ctx.lang` ("Deleted user" whole); ids never reach the client. |
| `messageViewsFromRows(ctx, viewerId, rows): Promise<ChatMessage[]>` | In the rows' order. 2 queries. | Caller checks membership. |
| `buildMessages(ctx, viewerId, ids): Promise<Map<ID, ChatMessage>>` | Messages by id. 3 queries. | Caller checks membership. |
| `threadView(ctx, thread, viewerId, data): ChatThread` | Participants (public profiles), last message, unread count, `blockedByMe` (direct chats only). No `title`: the app names threads. | |
| `buildThreads(ctx, viewerId, ids): Promise<Map<ID, ChatThread>>` | Threads by id. 6 queries. | Caller checks membership. |

### Live trips (`live.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `ARRIVED_AT_PICKUP_M` (100), `LIVE_SPEED_MPS` (7), `ROUTE_FACTOR` (1.3), `etaSeconds(meters): number` | ETA model: straight line × 1.3 at 25 km/h; "arrived" within 100 m. | |
| `liveTripView(ctx, trip, viewerId, live, booking): LiveTripState` | Phase (`not_started`, `driver_en_route`, `arrived_at_pickup`, `on_board`, `completed`), ETA to the viewer's pickup. | Driver position at full precision only while `in_progress`, to the driver and riders whose booking is `confirmed`, and only if the trip started less than `LIVE_TRIP_MAX_MS` (12 h) ago and the last position is at most `LIVE_POSITION_MAX_AGE_MS` (15 min) old; otherwise none and no ETA (the phase stays `driver_en_route`). Constants live in `ops/live.ts`. |
| `buildLiveTrips(ctx, viewerId, ids): Promise<Map<ID, LiveTripState>>` | Live states; trips the viewer is not on are left out. 4 queries. | Only the driver and riders holding a seat. |
| `buildLiveTrip(ctx, viewerId, tripId): Promise<LiveTripState \| null>` | One trip (`rides.getLiveTrip`); null = not on it (answer `not_found`). | As above. |

### Realtime events (`events.ts`)

`realtime.poll` (`services/realtime.ts`) reads each viewer's stored refs and passes them to `buildEvents`. The poll's
cursor is the opaque text `<xid>:<id>` (transaction id and row id, in commit order), not the id of the last row; only
rows of transactions that have ended are returned, so a poll can never skip an event (the reason is in the header of
`services/realtime.ts`). An old numeric cursor or one this database never issued is `invalid_input`.

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `buildEvents(ctx, viewerId, refs): Promise<(ServiceEvent \| null)[]>` | Each stored ref as the viewer sees it now, same order; null = drop it. Constant queries for any number of refs (`realtime.poll`). | `report.upserted`: visible report (see `buildVisibleReports`: also gone for a muted reporter); `report.removed`: always; `message`/`thread`: participant; `typing`: participant, not the typist, no block either way; `booking`: rider or driver; `trip`: the driver, a rider with any booking on it, or anyone with no block either way with the driver; `live`: on the trip (driver, rider holding a seat); `me`: own account, not deleted. |
| `buildEvent(ctx, viewerId, ref): Promise<ServiceEvent \| null>` | One ref. | As above. |

### Blocks (`blocks.ts`)

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `blockedEitherWay(ctx, a, b): Promise<boolean>` | `a` blocked `b` or `b` blocked `a`. | Use before new chats, bookings and messages. |
| `hiddenUserIds(ctx, viewerId): Promise<Set<ID>>` | People the viewer blocked and people who blocked the viewer. | Hide them from lists (reports, trips, drivers, presence). Muted reporters are separate (`mutedReporterIds`). |
| `mutedReporterIds(ctx, viewerId): Promise<Set<ID>>` | People whose road reports the viewer muted (`app.report_mutes`: a block made through a `reporter:<reportId>` handle). | A mute hides road reports only. It must never reach profiles, drivers, trips, chats or bookings, or those answers would show who the reporter is. |
| `hiddenReporterIds(ctx, viewerId): Promise<Set<ID>>` | `hiddenUserIds` plus `mutedReporterIds`. | Use for road reports (listings, votes, thanks, events, traffic); `hiddenUserIds` everywhere else. |
| `blockedBy(ctx, blockerId, ids): Promise<Set<ID>>` | Which of `ids` the blocker blocked (one direction, `blockedByMe`). | |

### Rows and loaders (`rows.ts`) and helpers (`shared.ts`)

Row types (`UserRow`, `MeRow`, `DriverRow`, `BaseRow`, `PrivateBaseRow`, `TripRow`, `BookingRow`, `SeatRow`,
`TripLiveRow`, `ThreadRow`, `ParticipantRow`, `MessageRow`, `ReportRow`, `ReviewRow`, and the JSON shapes
`AgreedPriceJson`, `PriceOfferJson`, `LocationJson`) are internal: never send a row to a client.

| Export | What it does | Privacy rule |
| --- | --- | --- |
| `loadUsers(ctx, ids): Promise<Map<ID, UserRow>>` | Public columns + driver verification. | No phone, no places. |
| `loadMeRow(ctx, userId): Promise<MeRow \| null>` | Own row with phone and places. | **Owner only.** |
| `loadDrivers(ctx, ids)`, `loadBases(ctx, driverIds)` | Driver rows (with `plate_full`) and public bases (home first). | `plate_full` only through `driverView`'s `showPlate`. |
| `loadPrivateBases(ctx, driverId): Promise<PrivateBaseRow[]>` | Bases with exact points. | **Owner only.** |
| `loadTrips`, `loadSeatHolders`, `loadBookings`, `loadTripLive` | By id / trip id (`loadSeatHolders`: confirmed, completed, no-show; oldest first). | Bookings hold exact pickups: only through `bookingView`. |
| `loadThreads`, `loadParticipants`, `loadMessages`, `loadLastMessages`, `loadUnreadCounts(ctx, viewerId, threadIds)` | Chat rows; last message per thread (ties by insertion order); unread = not the viewer's and newer than their read mark. | |
| `loadReports(ctx, viewerId, ids)`, `loadReviews(ctx, ids)` | Reports with reporter name, reputation, colour and the viewer's vote and thanks; reviews. | Reporter name only through `reportView` (alias). |
| `asCurrency`, `asPer`, `asOfferStatus` | Validate JSON values from `price_offer` / `agreed_price`. | |
| `SEAT_HOLDING`, `ACTIVE_BOOKING`, `isSeatHolding(status)` | `['confirmed', 'completed', 'no_show']`; `['requested', 'confirmed']`. | |
| `definedOnly(obj)`, `uniqueIds(ids)` | Drop `undefined` keys; distinct lower-cased uuids. | |
| `point(lat, lng)`, `msOf(iso)`, `groupBy(rows, key)` | `LatLng` from columns; ISO time → ms (missing: −∞); rows grouped into a `Map`. Used inside this folder and `ops`; not re-exported from `index.ts`. | |

## Operations (`backend/src/ops`)

Events are refs (`backend/src/core/events.ts`) to every affected user; each reader's poll builds them with
`buildEvents`, so a ref to someone who may not see the item is dropped there, never leaked.

### Audiences (`emit.ts`)

| Export | Who hears |
| --- | --- |
| `threadAudience(ctx, threadId)`, `emitThreadChanged(ctx, threadId)` | Thread participants: `thread.upserted`. |
| `emitMessagesChanged(ctx, threadId, messageIds)` | Thread participants: `message.upserted` per message. |
| `emitBookingChanged(ctx, { id, rider_id, driver_id })` | Rider and driver: `booking.upserted`. |
| `tripAudience(ctx, tripId)`, `emitTripChanged(ctx, tripId)` | Driver and every rider with a booking on the trip: `trip.upserted`. |
| `liveAudience(ctx, tripId)`, `emitLiveChanged(ctx, tripId)` | Driver and riders holding a seat: `live.updated`. |
| `emitMeChanged(ctx, userId)` | The user: `me.updated`. |

### Chats (`threads.ts`)

| Export | What it does | Events |
| --- | --- | --- |
| `SystemMessageKey`, `NewMessage`, `NewPriceOffer`, `MARK_READ_EVENT_LIMIT` (100) | Types of system keys (ARCHITECTURE §10.2) and message input. | |
| `ensureDirectThread(ctx, a, b, { tripId?, bookingId? }): Promise<ThreadRow>` | The pair's one direct thread (created if missing; context recorded). `a === b`: `invalid_input`. | None (an empty thread is not news). |
| `ensureGroupThread(ctx, tripId): Promise<ThreadRow \| null>` | The trip's group chat with the driver and riders holding a seat, created once and linked from the trip (locks the trip). Null: no trip. | None. |
| `addParticipant(ctx, threadId, userId): Promise<boolean>`, `removeParticipant(ctx, threadId, userId)` | Membership. | None. |
| `addMessage(ctx, input): Promise<{ message: MessageRow; created: boolean }>` | Stores a message, bumps the thread, the sender has read up to it. Same sender + `clientId` again: the stored message, `created: false`, nothing changes. | `message.upserted` + `thread.upserted` to participants. |
| `postSystem(ctx, threadId, key, params?, userParams?): Promise<MessageRow \| null>` | A system message (`userParams`: user ids named in it). Null: no such thread. | As `addMessage`. |
| `markThreadRead(ctx, threadId, userId): Promise<boolean>` | Read mark to now. False: not a participant. | Reader: `thread.upserted`; senders: `message.upserted` for their messages that became read (newest 100). |
| `bookingThread(ctx, booking): Promise<ThreadRow>` | The booking's rider–driver thread, created and linked if missing. | None. |

### Bookings and trips (`bookings.ts`)

Each throws `not_found` for a missing booking or trip and `conflict` when the state is not the one it changes.
Every system message also sends `message.upserted` and `thread.upserted` to that chat's participants.

| Export | What it does | System messages and events |
| --- | --- | --- |
| `lockPair(ctx, a, b)` (import from `../ops/bookings`; not re-exported by `ops/index.ts`) | Advisory lock on the pair of people (`pair:<smaller id>:<larger id>`), so a booking request cannot slip in beside a block being made. Gives no transaction id. Lock order everywhere: user lock (taken by the request runner), rate-limit lock, pair lock, then trip rows. | |
| `lockTrip(ctx, tripId)`, `lockBooking(ctx, bookingId)` | `select … for update`, trip before booking (every writer's order). | |
| `seatsTaken(ctx, tripId)`, `seatsLeft(ctx, trip)` | Seats held (confirmed, completed, no-show); free seats. Lock the trip first when deciding. | |
| `activeBookingBetween(ctx, riderId, driverId): Promise<BookingRow \| null>` | Latest requested or confirmed booking of the pair. | |
| `refreshDriverReliability(ctx, driverId): Promise<number>` | Share of accepted bookings (`confirmed_at` set) the driver did not cancel; 1 with none. | |
| `confirmBooking(ctx, bookingId): Promise<BookingRow>` | requested → confirmed (`seats_unavailable` with `details.seatsLeft`; trip must be `scheduled`; `blocked` with the neutral message "This request cannot be accepted" when either blocked the other, so the driver cannot tell who). Opens the booking chat and the group chat. | `system.bookingConfirmed` {name: driver} in the booking chat, `system.riderJoined` {name: rider} in the group; trip, booking, message and thread events. |
| `declineBooking(ctx, bookingId, reason?)` | requested → declined with the reason. | `system.bookingDeclined` {name: driver}; booking event. |
| `cancelBookingRecord(ctx, bookingId, by, reason?, onlyIf?)` | requested/confirmed → cancelled by `'rider'` or `'driver'`. `onlyIf`: cancel only if the booking still has that status once the locks are held (`conflict` otherwise); `block` uses it so a request the driver just accepted is not settled. An accepted seat: the rider leaves the group chat (unless another booking holds a seat), the trip changes, a driver's cancellation recomputes their reliability. Handler checks "not picked up". | `system.bookingCancelled` {name: canceller}; accepted: `system.riderLeft` {name: rider} in the group; booking (+ trip) events. |
| `pickUpRecord(ctx, bookingId)` | Confirmed rider on an `in_progress` trip picked up; twice changes nothing. | `system.pickedUp` {name: rider} in the group; booking and live events. |
| `startTripRecord(ctx, tripId)` | scheduled → in_progress (the handler checks the start window of `src/utils/trip-window.ts`: `conflict` with `details.reason` `too_early` / `too_late`). | `system.tripStarted`; trip and live events. |
| `completeTripRecord(ctx, tripId, { auto? })` | in_progress → completed: picked up → `completed`, other accepted → `no_show` (with `auto`, the clean-up closing a trip the driver forgot to end: all accepted riders → `completed`), requests → cancelled by the driver (as `cancelBookingRecord`); completed trips + 1; reliability; live position deleted. | `system.bookingCancelled` per open request, `system.tripCompleted` in the group; booking, trip and live events. |
| `cancelTripRecord(ctx, tripId, reason?)` | scheduled/in_progress → cancelled; every open booking cancelled by the driver with the reason; reliability if any was accepted; live position deleted. | `system.bookingCancelled` {name: driver} per booking, `system.tripCancelled` {reason?} in the group; booking and trip events. |

### Price offers (`offers.ts`), reputation (`reputation.ts`), live position (`live.ts`)

| Export | What it does | Events |
| --- | --- | --- |
| `acceptOffer(ctx, messageId): Promise<MessageRow>` | Pending offer → accepted; the chat's other pending offers → withdrawn; the offer's booking (must be requested/confirmed, else `conflict`) records `agreed_price`. Handler checks the viewer may answer. | `message.upserted` for each changed offer, `system.priceAgreed` {amount, per, currency}, booking event. |
| `declineOffer(ctx, messageId): Promise<MessageRow>` | Pending offer → declined (`not_found` for a message that is not an offer). | `message.upserted`. |
| `withdrawPendingOffers(ctx, threadId, senderId): Promise<ID[]>` | The sender's pending offers → withdrawn (a newer offer replaces them). | `message.upserted` each. |
| `addReputation(ctx, userId, points): Promise<number \| null>` | Adds points, never below 0; null for a deleted or unknown account. | `me.updated`. |
| `recordDriverPosition(ctx, driverId, location, heading?): Promise<ID[]>` | Stores the position on each of the driver's `in_progress` trips that started less than `LIVE_TRIP_MAX_MS` ago, read `for share` so a completion running at the same time cannot leave a position behind (`app.trip_live`, heading normalised to 0–360); for `profile.updateMyLocation` to call with every location. Returns those trip ids (none: nothing stored, no events). | `live.updated` to the driver and riders holding a seat. |

## Tests and fixtures

`backend/test/views.test.ts` covers the rules above with SQL fixtures from `backend/test/fixtures.ts`
(`insertUser`, `insertDriver`, `insertTrip`, `insertBooking`, `insertThread`, `insertMessage`, `insertReport`,
`insertBlock`, … and `withContext(api, { viewerId, lang }, fn)` to run views and ops in a real request context;
`takeEvents(api)` returns the refs they emitted).
