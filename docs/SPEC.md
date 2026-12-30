# Axiaway — product & design spec (v1, demo phase)

> The name is **Axiaway**, chosen by the founder on 2026-12-27 (the working name was Waymate). Founder approved this plan on 2026-12-05.
> Companion docs: `docs/ARCHITECTURE.md` (how it is built), `docs/COSTS.md` (what it costs), `docs/BACKEND_PLAN.md` (later).

## 1. Why this app exists (founder's intent)

1. **Navigation like Waze, but silent.** "The same things as Waze but without the talking, just showing the way."
2. **Drivers connected to each other.** See other app users, and know where traffic jams, accidents, police, hazards and checkpoints are, from reports by other users.
3. **Taxi drivers and people find each other for tomorrow.** A taxi driver sets a **home** and/or **work** location. People near it can see the driver, **chat** with them (3–4 riders may each chat and share the car) and **book them for the next day**, so the driver doesn't leave home with an empty car and riders get a cheaper, faster ride. Price and payment are **agreed between rider and driver in the chat; the app never touches money** ("they agree on it, we don't intervene").

Launch market: **all of Iraq**. Languages: **Arabic, Kurdish (Sorani), English**. Platforms: **iPhone + Android** (Expo), with a web build used for previews.
The founder asked for an app that is **secure, very good looking, smooth and user-friendly**. The real server/database comes in the next phase; this phase builds the complete app on a **demo backend** so every screen works.

### Goals
- Every screen in §5 works end-to-end in demo mode, in all three languages, light and dark, on phone sizes 360–430 pt wide.
- Driving UI is glanceable: one primary action per moment, big type, big targets, no reading while moving.
- Privacy by default: nobody sees anyone's exact home, phone number or full licence plate unless a booking makes it necessary.
- Backend-ready: screens only talk to `services` (contracts) so the real backend drops in without screen changes.

### Non-goals (this phase)
Real backend, real SMS, payments of any kind, an admin panel, push-notification server, background location, CarPlay/Android Auto, voice of any kind.

### Anti-goals (would make it a failure even if it "works")
- Any spoken audio or sound effects by default. (Optional silent **haptic** cues only.)
- Showing a driver's exact home location, or a rider's exact pickup point before the driver confirmed them.
- Forms or typing required while the car is moving.
- Price or payment mechanics forced on users (no prices on listings; price lives in chat).
- Generic "template" look: stock gradients, emoji as icons, purple-blue AI gradients, inconsistent spacing.
- Mirroring turn arrows in right-to-left languages (a left turn is a left turn).

## 2. People

| Who | What they want | Key moments |
|---|---|---|
| **Rider** (student, employee) | A cheap, reliable ride tomorrow morning/evening without haggling at the roadside | Find drivers living near me → chat → book a seat → get reminded → watch driver arrive |
| **Taxi driver** | Start the day with a full car from home, and go home full from work | Set home/work → post tomorrow's trips → accept riders → pickup order → done |
| **Everyday driver** | Avoid jams, checkpoints, accidents; quiet guidance | Search → route → silent turn-by-turn → report hazards with one tap |

One account can be rider and driver (driver mode after driver setup).

## 3. Information architecture

Tabs (native tab bar on iOS/Android; custom bottom bar on web):
1. **Drive** (`/`) — map, search, reports, nearby users, navigation.
2. **Rides** (`/rides`) — riders: drivers near you + my bookings. Drivers (segment switch): my trips + requests.
3. **Inbox** (`/inbox`) — chats (direct + trip groups), unread badges.
4. **Profile** (`/profile`) — me, reputation, saved places, driver mode, settings, safety.

Full-screen / stacked routes (see ARCHITECTURE §2 for files): onboarding flow, `/search`, `/navigate`, `/drivers/[id]`, `/trips/[id]`, `/book/[tripId]`, `/bookings/[id]`, `/chat/[threadId]`, `/driver/setup`, `/driver/post-trip`, `/driver/trips/[id]`, `/settings/*`, `/safety`, `/safety/contacts`, `/report-user`.

## 4. Product rules decided with the founder

- **No voice.** Guidance is visual. Optional "Vibrate before turns" (default ON) and a visual pulse of the turn banner near the turn.
- **Price agreed in chat.** Listings never show a price; they show "Price: agree in chat". Chat offers a **price offer card** (amount in IQD, per seat or per trip) that the other side can Accept/Decline; an accepted offer is shown on the booking as "Agreed: 3,000 IQD per seat — pay the driver directly". The app records it only; it never processes payments.
- **Bookings are for tomorrow by default**, up to 7 days ahead. Drivers can repeat trips on weekdays (default Sun–Thu, Iraqi work week; week starts Saturday in pickers).
- **Licensed taxi drivers only** may offer rides: driver setup asks for licence, taxi permit, vehicle registration photos → status "pending" → "verified" (demo auto-verifies after a short delay). Riders see a verified badge; filter "Verified only" defaults ON.
- **Iraq-wide**: search limited to Iraq; default map centre Baghdad (Tahrir Square) when location is unavailable; time zone Asia/Baghdad; currency IQD (thousands separators, no decimals).

## 5. Feature specs

Each bullet is a requirement. "AC" = acceptance check used in review.

### 5.1 Onboarding & sign-in (`(onboarding)` group)
1. **Language** — first screen, three large cards: English / العربية / کوردی (native names), shows a short greeting in each. Picking one applies immediately (RTL for ar/ckb; native may need an app restart, handled automatically with a short "Applying…" state).
2. **Welcome** — 3 swipeable slides with custom illustrations (SVG, on-brand, no stock art): "Navigate in silence", "Beat traffic together", "Book tomorrow's ride today". Skip + Next/Get started; page dots; respects RTL swipe direction.
3. **Phone** — country fixed to Iraq (+964 chip). Accepts `07XX XXX XXXX` or `7XX XXX XXXX`; formats as you type; validates Iraqi mobile (`+9647` + 9 digits). Consent line with Terms/Privacy links. "Send code" disabled until valid.
4. **Verify** — 6 boxes, auto-advance, paste support, auto-submit; resend countdown (60 s); wrong-code shake + message; lockout message after 5 tries. **Demo**: a banner shows the demo code with a "Fill" button.
5. **Profile setup** (new users) — name (required, 2–40 chars), optional photo, "How will you use Axiaway?" → Rider / Taxi driver / Both (driver choices lead to driver setup later from Rides, not now).
6. **Permissions** — explains why location is needed (map, guidance, nearby drivers) with an illustration; "Allow location" → OS prompt; "Not now" continues with Baghdad as the default area. Second card for notifications ("ride reminders"). Never blocks entry.
- AC: whole flow ≤ 60 s in demo; works offline-first; keyboard never covers inputs; back navigation sensible; all three languages read naturally.

### 5.2 Drive — map & search (`/`)
- Full-bleed map; my position puck; floating **search bar** "Where to?" at top with Home/Work quick chips (set them if empty); round buttons: **Recenter / follow**, **Layers** (traffic on/off, reports on/off, nearby users on/off), and a large **Report** button (bottom end corner, saffron).
- Map shows: road reports (icon pins), traffic jam segments (orange/red/maroon lines), nearby app users (small car glyphs, approximate), my puck.
- A small chip shows "**N users nearby**" (short, so that it fits narrow phones). Tapping a report pin opens its detail sheet (§5.3).
- **Search** (`/search`, modal): input autofocus, recent searches, saved places, results from search API (biased to current location, limited to Iraq, shows distance), "Choose on map" (pin drop with reverse-geocoded label). Selecting → route preview.
- AC: map pans smoothly at 60 fps with ~50 markers; search results appear within ~300 ms after typing pauses (debounce 250 ms); offline shows a friendly message and curated places still work.

### 5.3 Route preview, navigation, arrival
- **Preview**: up to 3 routes drawn (selected in brand lapis with casing, others grey, tappable); bottom card with ETA clock time, duration, distance, main roads, alerts on route ("2 reports on this route"), buttons: **Go** (primary), **Steps**, **Share ETA** (native share text), and **Demo drive** (demo/web only: simulates driving along the route).
- **Navigation** (`/navigate`, full screen, tab bar hidden, screen kept awake):
  - Top **turn banner**: big maneuver arrow (custom SVG set: straight, slight/normal/sharp left/right, U-turn, roundabout with exit number, merge, fork, ramp, arrive), distance to the turn (large digits), street name; a "Then" chip with the following maneuver when it comes within 150 m. Lane arrows when known.
  - Bottom bar: arrival time (large), minutes and km left; **End** button; **Report** button; route overview toggle.
  - Speed bubble (current km/h).
  - **Alerts ahead**: when a report lies ahead on the route within 1.5 km: slim banner "Police • 800 m", colour of the report type.
  - **Still there?** prompt when passing within 80 m of a report: two big buttons (Still there / Not there), auto-dismiss after 8 s; one tap = vote.
  - Camera: heading-up, tilted ~50°, zoom adapts to speed, puck in the lower third. User panning → "Recenter" pill.
  - Off-route (> 40 m from route for > 5 s) → automatic reroute with a subtle "Finding a new route…" banner.
  - Haptics (setting): short tap at 300 m, double tap at 50 m before a turn; the banner pulses at < 100 m.
  - Arrival (< 30 m): "You've arrived" card with destination name, trip time, "Done" and "Rate this route?" (thumbs).
- AC: correct maneuver arrows (never mirrored in RTL), numbers formatted per language, step advancement and reroute logic covered by unit tests; demo drive runs smoothly at 1 update/s with animated camera.

### 5.4 Community: reports, traffic, nearby users, reputation
- **Report sheet**: grid of 6 big tiles (Traffic, Police, Accident, Hazard, Checkpoint, Closure) with custom icons and type colours; tapping a tile shows its subtypes (e.g. Traffic: Moderate / Heavy / Standstill; Hazard: Object on road / Pothole / Stopped vehicle / Flooding / Dust storm / Fog / Construction; Checkpoint: Moving normally / Slow / Closed) and a **Send** button; while moving there is no note field ("Add a note" only when stopped). Undo for 4 s after sending ("Report sent · Undo"). Rate limited (show friendly "Please wait a moment" message).
- **Report pins**: colour + icon by type; fade with age; my own reports marked.
- **Report detail sheet**: type/subtype title, distance and age ("5 min ago · 1.2 km"), road name, reporter alias + level, counts, **Still there / Not there** buttons, **Thanks** (heart), "Remove" for my own.
- Expiry: traffic 30 min, police 60 min, accident 120 min, hazard 240 min, checkpoint 120 min, closure 24 h; a report is removed early when `notThere ≥ stillThere + 3`; each "still there" vote extends expiry by half its lifetime (capped).
- **Reputation**: +5 per report, +1 per "still there" received, +1 per thanks. Levels: Newcomer (0), Scout (50), Guide (200), Navigator (600), Legend (1500). Shown in Profile with progress.
- **Nearby users**: approximate positions (grid snapped 300 m + per-session id); taxis drawn differently; ghost mode hides me (settings).
- AC: sending a report takes ≤ 2 taps from the map; votes update counts immediately (optimistic) and roll back on error.

### 5.5 Rides — rider (`/rides` rider segment)
- Header with segment control (Rider | Driver — driver segment only after driver setup; otherwise a "Become a driver" card).
- **Upcoming rides** strip (my confirmed/requested bookings) at the top when present.
- **Drivers near you**: centred on my location (or my saved Home if set — toggle "Near: Current location | Home"), list sorted by distance, filters: day (Tomorrow default / Today / pick date ≤ 7 days), time (Morning / Afternoon / Evening / Any), seats ≥ N, Verified only. List/Map toggle: map shows drivers' **approximate areas** as soft circles, never points.
- **Driver card**: avatar, name, verified badge, rating (★ 4.8 · 126), car (make model, colour dot, AC icon), "Home area: Karrada · 1.2 km", next trips ("Tomorrow 07:30 → Mansour · 2 seats left"), "Price: agree in chat".
- **Driver profile** (`/drivers/[id]`): header, badges (verified, reliability %, replies in ~5 min), car, base areas on a small map (circles), languages, preferences, upcoming trips (bookable rows), reviews; sticky actions **Message** and **Book a seat**.
- **Trip details** (`/trips/[id]`): time ± flex, from (approx area) → to, seats left as seat icons, riders already on it (avatars, first names), driver mini-card, **Book a seat**.
- **Booking** (`/book/[tripId]`): seats stepper (≤ seats left), **pickup point** (defaults to my location or Home; adjustable pin on a small map; note: "Your exact pickup is shared with the driver only after they accept"), optional drop-off, note to driver (140 chars), price info ("You'll agree the price with the driver in chat. Axiaway never takes payments."), **Send request**. Success screen: "Request sent to Ahmed" with next steps + "Open chat".
- **Booking status** (`/bookings/[id]`): status timeline (Requested → Confirmed → Driver on the way → Picked up → Completed), agreed price (if any), driver card, car + **full plate once confirmed**, pickup point, actions: Chat, Cancel (with reason), Share trip (native share), **SOS**. On trip day: live map with driver position and ETA to pickup, "I'm outside" quick message. After completion: rate (stars + optional comment). Demo: "Simulate trip day" button.
- Reminders: local notification the evening before (20:00) and 30 min before departure (permission permitting).
- AC: no prices anywhere on listings; plate masked until confirmed; distances rounded (≥ 100 m steps) and computed from approximate centres.

### 5.6 Rides — driver (`/rides` driver segment + `/driver/*`)
- **Become a driver** (`/driver/setup`, 4 steps with progress): (1) Car — make/model (common Iraqi taxis suggested: Kia Cerato, Hyundai Elantra, Toyota Corolla, Kia Rio, Nissan Sunny, Hyundai Accent, Toyota Camry, Chevrolet Optra, Saipa Saba), colour swatches, year, plate (province + number), seats 1–6, AC; (2) Bases — set Home and/or Work on a map ("Riders only see the neighbourhood, never your exact location" with a visual of the fuzzed circle); (3) Documents — driving licence, taxi permit, vehicle registration (camera or gallery; on web: file picker); (4) Review & submit → status Pending → (demo) Verified after ~5 s with a celebratory but restrained confirmation.
- **Driver home**: verification banner if not verified; **Tomorrow** section with my trips (time, from → to, seat dots, pending request badge); **Requests** list (rider avatar, rating, seats, pickup distance from my base, message preview) with Accept / Decline; **Post a trip** button; quick templates "Morning from Home" / "Evening from Work".
- **Post a trip** (`/driver/post-trip`): day (Tomorrow default, next 7 days), departure time (15-min steps), flex (±0/10/15/30 min), from (Home / Work / current location), to (search or map), seats, repeat weekdays (Sat-first), note. Live preview card of how riders will see it.
- **Manage trip** (`/driver/trips/[id]`): riders confirmed + requests, pickup order (nearest-neighbour from base, reorderable), **Start trip** → navigation through pickups (uses `/navigate` with waypoints), mark picked up, **Complete** → rate riders. Group chat shortcut. Cancel trip (with reason; riders notified by system message).
- AC: driver never sees a rider's exact pickup until accepting; accepting more riders than seats is impossible; all states have empty/loading/error designs.

### 5.7 Chat (`/inbox`, `/chat/[threadId]`)
- **Inbox**: threads sorted by last activity; avatar (group = stacked avatars), title, trip context chip ("Tomorrow 07:30 · Karrada → Mansour"), last message preview (system messages translated), time, unread badge; swipe/long-press: mute, delete (local), block. Empty state illustration.
- **Chat**: header (avatar, name, verified, rating; tap → profile), trip context banner, messages (bubbles: mine = lapis, theirs = surface; correct RTL alignment; grouped by sender and day separators), statuses (sent ✓, read ✓✓), typing indicator, **quick replies** ("I'm outside", "5 minutes late", "On my way", "Where exactly?"), composer (multiline, 1000 chars), **price offer** button (sheet: amount with IQD presets 1,000/2,000/3,000/5,000/10,000/custom, per seat/per trip) → card with Accept/Decline for the other side, **share location** (pickup point). Safety notice at the top of new threads ("Keep chats respectful. Axiaway never asks for money or card details."). Links are shown as plain text with a warning when opened. Menu: view profile, block, report.
- Group chats: driver + confirmed riders of a trip; system messages for joins/cancellations/trip start.
- Demo: drivers reply after 2–6 s in the current UI language with context-aware canned replies; they accept reasonable price offers or counter-offer.
- AC: messages are sanitised (control/bidi-override characters removed), rate limited, never rendered as HTML; scroll stays pinned to newest; keyboard handling correct on iOS/Android/web.

### 5.8 Profile, settings, safety
- **Profile tab**: avatar + name + rating + member since; reputation level card with progress; driver mode switch/entry; sections: Saved places (Home/Work), Settings, Safety centre, Invite friends (share text), Help & feedback, About.
- **Settings**: Language (with restart note), Appearance (System/Light/Dark), Numbers (Arabic-Indic ٠١٢ or Western 012 digits; default by language), Map & guidance (traffic layer, show reports, show nearby users, vibrate before turns, keep screen on), Privacy (visibility: Visible / Anonymous / Ghost; "Share my approximate area as a driver"), Notifications (ride reminders, chat messages, report confirmations), Blocked users, Account (phone masked, sign out, **delete account** with confirmation).
- **Safety centre** (`/safety`): big **SOS** with Iraq emergency numbers (from `src/config/emergency.ts`) — tap to call; trusted contacts (stored only on device, max 5); "Share my trip" (native share text with driver name, car, plate (if confirmed), pickup time); safety tips; report a problem.
- **About**: version, open-source licences, **map data © OpenStreetMap contributors** attribution, Terms, Privacy.
- AC: every setting persists across restarts; delete account wipes local data and returns to onboarding.

## 6. Design direction

**Idea:** *quiet guidance* — the app never talks; it shows. Calm, confident, neighbourly. Visual roots in Mesopotamia: **lapis lazuli blue and saffron gold** (Ishtar Gate glaze) over warm **sand** neutrals by day and **night-lapis** after dark. Clean geometry, generous space, big numbers.

### 6.1 Colour tokens (implemented in `src/theme`)
| Token | Light | Dark | Use |
|---|---|---|---|
| bg | #F6F4EF | #0A0E1A | screen background |
| surface | #FFFFFF | #121829 | cards, sheets, bars |
| surfaceAlt | #EFECE4 | #19213A | inputs, chips, grouped rows |
| border | #E3DED3 | #252E4A | hairlines |
| text | #11151F | #EEF1F8 | primary text |
| textSecondary | #5B6170 | #A6AEC4 | secondary text |
| textTertiary | #8A8F9C | #737C96 | hints, placeholders |
| primary (lapis) | #1F4FD8 | #3563F0 | primary buttons, route, links |
| primarySoft | #E6ECFD | #1A2550 | selected chips, my bubbles bg alt |
| onPrimary | #FFFFFF | #FFFFFF | text on primary |
| accent (saffron) | #F2A71B | #F5B53F | Report button, highlights, reputation |
| onAccent | #2A1E00 | #2A1E00 | text/icons on accent |
| success (palm) | #12945A | #2BC27E | confirmed, verified |
| warning | #E58A00 | #F2A33A | pending, moderate traffic |
| danger | #D92D3A | #FF5A64 | SOS, destructive, heavy traffic |
Report type colours: traffic #E8590C, police #1F4FD8, accident #D92D3A, hazard #F2A71B, checkpoint #0F9D8F, closure #7A1630. Traffic severity: moderate #F2A33A, heavy #E8590C, standstill #A61E2A. Route casing: white (light) / #0A0E1A (dark); alternative routes #9AA3B5.

### 6.2 Type
- English: **Plus Jakarta Sans** (400/500/600/700/800). Arabic & Kurdish: **Vazirmatn** (400/500/600/700/800) — the only Google font family we verified to contain every Sorani letter (ڕ ڵ ێ ۆ ە).
- Scale (pt / line height): display 34/40 (800), title 26/32 (700), headline 20/26 (700), body 16/24 (400/500), callout 15/21 (500), caption 13/18 (500), micro 12/16 (600; the 12 px minimum). Navigation numerals: 44/48 (800, tabular). Arabic-script line heights ×1.15.
- Sentence case everywhere; no ALL CAPS labels; no letter-spaced eyebrow text.

### 6.3 Shape, space, depth, motion
- 4-pt grid (4, 8, 12, 16, 20, 24, 32, 40, 48). Radius 8 / 12 / 16 / 24 / pill. Screen side padding 20.
- Light theme: soft shadows (y 4, blur 16, 8% black) for floating map controls; dark theme: 1 px borders instead of shadows.
- Motion: springs (damping 18, stiffness 220) for sheets/cards; 180 ms ease-out fades; press = scale 0.97 + light haptic; respect Reduce Motion.
- Iconography: `@expo/vector-icons` (Ionicons for UI, MaterialCommunityIcons for road things: police-badge, car-emergency, alert, boom-gate, road-variant, traffic-cone, sign-caution). Custom SVG for turn arrows, report tiles and onboarding illustrations. **No emoji as icons.**
- Touch targets ≥ 48 pt (≥ 56 pt in navigation). Primary actions sit in the thumb zone.

### 6.4 Map look
- Native: Google Maps (custom light/dark JSON styles: muted POIs, calm sand land, lapis water accents, roads readable) or Apple Maps on iOS without a Google key; traffic layer toggle.
- Web preview: MapLibre + OpenFreeMap styles tuned at runtime toward the same palette.
- Route: lapis 7 pt with 2 pt casing; alternatives grey; jams overlay the route segment.

### 6.5 RTL & localisation rules
- Use logical layout (`start`/`end`, `marginStart`, `paddingEnd`, `flexDirection: 'row'` mirrors automatically under RTL). Directional icons (back chevrons, "next" arrows) flip; **map-related arrows, turn arrows, compass and maps never flip**.
- Numbers: Arabic-Indic digits by default for ar/ckb (setting to switch). Phone numbers, plates and times stay left-to-right inside RTL text (wrap with LRM/isolation where needed).
- Arabic: clear Modern Standard Arabic with familiar Iraqi words (تكسي، سيطرة). Kurdish: standard Sorani orthography using Kurdish letters (ک not ك, ی not ي, ە ێ ۆ ڕ ڵ). Glossary in ARCHITECTURE §7. All translations are drafts for native review (`docs/TRANSLATIONS.md`).

### 6.6 States
Every data view has designed **loading** (skeletons, not spinners, for lists), **empty** (small illustration + one action), **error** (plain message + Retry) and **offline** states. Toasts for confirmations ("Report sent", "Request sent").

## 7. Privacy & security requirements
1. Exact locations: driver bases public only as grid-snapped (500 m) centre + radius + neighbourhood name; nearby users snapped (300 m) with rotating ids; rider pickup exact only to an accepted driver.
2. Personal data: phone never shown to other users; plate masked until confirmed booking; trusted contacts and session token stored only on device (SecureStore).
3. Input validation (zod) on every service call; text sanitised (trim, NFC, strip control and bidi-override characters, length caps).
4. Rate limits: reports 1/30 s & 10/h; messages 20/min; code requests 1/60 s & 5/h; code checks 5 per code then lockout 15 min.
5. Abuse: block (hides their threads, trips, reports), report user (reasons), report credibility via votes/reputation, auto-expiry.
6. Safe chat: no HTML, links not auto-opened (warning first), detection of card numbers → gentle warning.
7. Permissions just-in-time with explanations; location "while using" only.
8. No secrets in the app bundle; only public, platform-restricted keys via env; HTTPS only.
9. Logs never contain phone numbers, tokens or exact coordinates (`utils/logger` redacts).
10. Account deletion available in-app.

## 8. Demo mode
- Seeded around the user's location (or Baghdad) on first launch: 12 drivers with Iraqi names (mixed Arabic/Kurdish/Latin spellings), cars, home/work areas named after real neighbourhoods when possible, trips for the next 7 days (mostly tomorrow morning/evening); 25 nearby users; 10 reports + 3 traffic segments along real roads (via routing service when online); 2 bookings for me (1 confirmed tomorrow with an accepted price offer, 1 requested); 3 chat threads (direct with each driver + a trip group).
- Simulation: nearby users drift; new reports appear occasionally; drivers reply in chat and accept/decline requests after a short delay; "Simulate trip day" drives the booked driver to my pickup.
- Settings → About shows "Demo mode" and a "Reset demo data" button.
