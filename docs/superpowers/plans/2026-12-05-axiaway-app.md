# Axiaway App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the complete Axiaway app for iPhone, Android and a web preview, in English, Arabic and Kurdish (Sorani), on a demo backend. It covers silent turn-by-turn navigation, community road reports, booking a taxi driver for tomorrow, and chat.

**Architecture:** The app is contract-first. Screens talk only to `services`, the interfaces in `src/services/contracts.ts`. For now an in-memory demo backend implements them, and it enforces the same validation, privacy and rate-limit rules the real server will. TanStack Query hooks wrap the services, and zustand stores hold device state. One `<AppMap>` API has two implementations: native (react-native-maps) and web (maplibre). Work is split by folder ownership, so agents build in parallel in one working tree. Tasks that depend on each other run one after another in a track.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19.3 + React Compiler, TypeScript 6, expo-router 58, @expo/ui, Reanimated 4, react-native-maps 1.29, maplibre-gl 6, TanStack Query 5, zustand 5, zod 4, i18next 27, date-fns 4, turf 7, jest-expo 58, Playwright (screenshots).

**Spec:** `docs/SPEC.md` covers behaviour and design. `docs/ARCHITECTURE.md` covers structure, ownership, conventions and the cross-feature contracts in §10. Read both before your task.

## Global Constraints

- No voice and no sound of any kind. Guidance is visual, plus optional haptics ("Vibrate before turns", default ON).
- Listings never show a price. They show "Price: agree in chat". The price-offer card lives only in chat, and the app never processes payments.
- Bookings default to tomorrow and can be up to 7 days ahead (`MAX_BOOKING_DAYS_AHEAD = 7`). Repeating trips default to Sunday–Thursday. Weekday pickers start on Saturday (`WEEKDAYS_SAT_FIRST`).
- Iraq only:
  - Search stays inside `IRAQ_BOUNDS`.
  - The default centre is Tahrir Square, 33.3287, 44.4209.
  - Time is Asia/Baghdad, fixed UTC+3, through `@/utils/time` only.
  - Currency is IQD, with thousands separators and no decimals.
- Languages are `en`, `ar` and `ckb`; `ar` and `ckb` are right-to-left.
  - Arabic-Indic digits are the default in `ar` and `ckb` (Settings → Numbers).
  - Turn arrows, maps and the compass never mirror.
  - Phones, plates and clock times stay left-to-right inside right-to-left text.
- Fonts: Plus Jakarta Sans for `en`, Vazirmatn for `ar` and `ckb`, weights 400–800. Arabic-script line height is ×1.15.
- Colours, type scale, spacing, radius and motion come only from `src/theme/tokens.ts`.
- Touch targets are at least 48 pt (at least 56 pt in navigation). Screen side padding is 20.
- Privacy:
  - Driver bases are public only as a 500 m grid-snapped centre, a radius and an area name.
  - Nearby users are snapped to 300 m and get rotating ids.
  - A rider's exact pickup goes only to the driver who accepted them.
  - The plate stays masked until a booking is confirmed.
  - Phone numbers are never shown to other users.
- Rate limits:
  - Reports: 1 per 30 s and 10 per hour.
  - Messages: 20 per minute.
  - Code requests: 1 per 60 s and 5 per hour.
  - Code checks: 5 per code, then a 15-minute lockout.
- Text sanitising: trim, NFC, and strip control and bidi-override characters (U+202A–202E, U+2066–2069). Length caps: name 2–40, notes 140, messages 1000.
- Every data view has a skeleton loading state, an empty state with an illustration and one action, an error state (message + Retry), and an offline message.
- Banned: `Alert.alert` (it is silent on web), `console.log`, `any`, emoji as icons, and ALL CAPS labels. Hex colours appear only in theme, map styles and illustrations. Use `start`/`end` layout, never `left`/`right`.
- Every screen works on web and is checked with `node scripts/web-check.mjs`.

## Review Focus

1. **Digits typed in Arabic-Indic (٠١٢) or Extended Arabic-Indic (۰۱۲), or pasted with `+964`, spaces or dashes.** This applies to phone, code, seats, price and plate inputs. Expected: they are accepted and normalised (`normalizeDigits`). Pinned by the F2 validation tests, the P phone and code tests, and the RD plate test.
2. **The device time zone is not Asia/Baghdad, or it is 21:00–24:00 UTC.** Expected: "Tomorrow", trip dates, filters and reminders are all computed in Baghdad time. Pinned by `src/utils/time.test.ts`, the F2 seed test and the RR default-filter test.
3. **No location** (permission denied, web without geolocation, GPS silent). Expected: the app uses the last known point or Baghdad, rides and map work, and nothing spins forever. Pinned by the F2 location test (denied → default fix) and the N drive-screen test (renders with `DEFAULT_FIX`).
4. **Network failures** (offline, OSRM or Photon timeout at 8 s, HTTP 5xx). Expected:
   - A fallback route with `source: 'fallback'`.
   - Curated places stay searchable.
   - A friendly offline message, with no infinite spinner.

   Pinned by the F2 OSRM and Photon client tests with a rejecting or slow `fetch`.
5. **Double taps and races:**
   - a booking request sent twice;
   - a driver accepting more riders than seats;
   - a chat message sent twice;
   - rapid report taps.

   Expected: idempotent or rejected, and seats never exceed the total. Buttons are disabled while pending. Pinned by the F2 mock rides tests (`conflict`, `seats_unavailable`), the chat `clientId` de-duplication test and the reports rate-limit test.

---

## How the work runs

| Phase | Tasks (parallel unless noted) | Ports for web-check |
|---|---|---|
| 0 | Task 0, shared contracts and tooling (lead). **Done.** | — |
| 1 Foundation | Track F1: F1a (Steps 1–5: format, language hook, common/errors, theme, UI kit, illustrations, `/dev/kit`) → F1b (Steps 6–8: providers, root layout and guards, tabs, routes, icon) ∥ Track F2: F2a (utilities, rules, the whole mock backend with temporary synthetic routing/geocoding, `system.json` demo replies; Steps 1–5 and 7) → F2b (OSM clients and curated places wired into the mock, query hooks, realtime sync, location, notifications, full bootstrap; Steps 6, 8, 9) ∥ Track F3 | 4101, 4102, 4103 |
| 2 Features | Track A: N → R ∥ Track B: RR → RD ∥ Track C: C → P | N 4201, R 4202, RR 4203, RD 4204, C 4205, P 4206 |
| 3 Verify | V1 checks and screenshot matrix → V2 reviews (design, i18n/RTL, security/privacy, correctness) ∥ → V3 fixes | 43xx |
| 4 Deliver | lead | — |

Every task ends with these checks (also in ARCHITECTURE §9):
1. `npx tsc --noEmit` prints no error in files you own.
2. `npx jest <your folders>` is green.
3. `npx expo lint` reports no error in files you own.
4. `node scripts/web-check.mjs --port <port> --out /tmp/wm-<task> --routes "<your routes>" --lang en,ar --theme light,dark` runs, and you **Read** the screenshots and fix what looks wrong.
5. You append an entry to `docs/PROGRESS.md`.

Nobody runs git commands that change state; the lead keeps snapshots. Native iOS and Android cannot be run in this container. Code native paths carefully against the installed type definitions, and say in PROGRESS what was only verified on web.

---

## Task 0: Shared contracts and tooling (lead) — DONE

**Files (all exist):**
- `src/services/types.ts`, `src/services/contracts.ts`, `src/components/map/types.ts`
- `src/theme/tokens.ts`, `src/config/app.ts`, `app.config.ts`
- `src/stores/settings-store.ts`, `session-store.ts`, `location-store.ts`
- `src/utils/time.ts`, `src/utils/digits.ts`
- `src/i18n/index.ts`, `src/i18n/i18next.d.ts`, and 33 namespace files `src/i18n/locales/{en,ar,ckb}/<ns>.json` (each starts as `{}`)
- Stubs that F2 replaces:
  - `src/services/mock/index.ts`
  - `src/services/queries/{index,realtime-sync,use-unread-count}.ts`
  - `src/services/bootstrap.ts` (already handles the `?wm_demo=1&lang&theme&driver` and `?wm_fresh=1` screenshot params)
- `scripts/web-check.mjs`, `scripts/copy-maplibre-worker.mjs` (postinstall), `public/maplibre-gl-worker.mjs`, `jest.setup.ts`, `eslint.config.js`

**Verified:**
- tsc reports 0 errors, and jest passes 18/18 (time, digits and store tests).
- The lint config is installed.
- A web export takes 18 s.
- maplibre with OpenFreeMap tiles renders in headless Chromium via `await import('maplibre-gl')` + `setWorkerUrl('/maplibre-gl-worker.mjs')`.

**Produces (read the files for full signatures):**
- `useSettingsStore` (language, theme, digits, map, privacy, notifications, recentSearches and their setters, `reset`).
- `useSessionStore` (status, userId, the welcomeSeen/profileComplete/permissionsSeen/driverMode flags and their actions, `resetAll`), plus `nextOnboardingStep(session, language)` and `isOnboardingComplete(...)`.
- `useLocationStore` (permission, gps, simulated, lastKnown, `setGps`, `setSimulated`, `loadLastKnown`), plus `selectEffectiveFix`, `useEffectiveFix`, `DEFAULT_FIX` and `Fix`.
- `@/utils/time`: `baghdadParts`, `todayInBaghdad`, `tomorrowInBaghdad`, `addDays`, `daysBetween`, `weekdayOf`, `toInstant`, `dayOffset`, `upcomingDates`, `timeOfDayOf`, `minutesOfDay`, `formatLocalTime`, `roundUpToStep`, `WEEKDAYS_SAT_FIRST`, `DEFAULT_WORK_WEEKDAYS`.
- `@/utils/digits`: `normalizeDigits`, `onlyDigits`, `toArabicIndicDigits`, `parseIntLoose`.
- `@/i18n`: `i18n`, `NAMESPACES`, `resources`.
- `@/services/bootstrap`: `useAppBootstrap`, `parseDemoParams`, `applyDemoParams`, `DEMO_USER_ID = 'demo-me'`.
- `@/theme/tokens`: `palette`, `reportColors`, `onReportColors`, `trafficColors`, `avatarColors`, `carColors`, `spacing`, `radius`, `layout`, `typeScale`, `fontFamilies`, `motion`, `shadows`, `ARABIC_LINE_HEIGHT_FACTOR`.

---

## Phase 1 — Foundation

### Task F1: Theme, UI kit, formatting and language, app shell, app icon (port 4101)

**Files:**
- Create: `src/theme/index.tsx`.
- Create: `src/components/ui/` — one file per component listed under Produces, plus `index.ts`.
- Create: `src/components/illustrations/` (`illustration.tsx` + one file per illustration).
- Create: `src/components/navigation/web-tab-bar.tsx`.
- Create: `src/i18n/format.ts`, `src/i18n/format.test.ts`, `src/i18n/use-app-language.ts`, `src/i18n/locales.test.ts`.
- Fill: `src/i18n/locales/{en,ar,ckb}/{common,errors}.json`.
- Create: `src/utils/haptics.ts`, `src/providers/app-providers.tsx`.
- Replace: `src/app/_layout.tsx` (currently a temporary `Slot`).
- Create: `src/app/+not-found.tsx`, `src/app/(tabs)/_layout.tsx`, and `(tabs)/{index,rides,inbox,profile}.tsx`.
- Create: `src/app/(onboarding)/_layout.tsx` and `(onboarding)/{index,language,welcome,phone,verify,profile-setup,permissions}.tsx`.
- Create every stacked route in ARCHITECTURE §2 as a `PlaceholderScreen`.
- Create: `src/app/dev/kit.tsx`.
- Create: `scripts/make-icons.mjs`.
- Replace: `assets/images/{icon,splash-icon,favicon,android-icon-foreground,android-icon-background,android-icon-monochrome}.png`.

**Interfaces:**
- Consumes (Task 0 contracts):
  - tokens; `useSettingsStore`; `useSessionStore` + `nextOnboardingStep`; `useAppBootstrap`; `useRealtimeSync` and `useUnreadCount` from `@/services/queries` (stubs now, real after F2);
  - `queryClient` from `@/services/query-client`; `i18n` from `@/i18n`; `toArabicIndicDigits`; `@/utils/time`; `isServiceError` from `@/services/contracts`.
- Produces:
  - `useTheme(): { scheme: 'light'|'dark'; colors: ColorTokens; spacing; radius; layout; typeScale; motion; shadows; isRTL: boolean; fontFamily(weight: FontWeight): string; textStyle(variant: TypeVariant, weight?: FontWeight): TextStyle }`. `scheme` follows `settings.theme`, or the system when that is `'system'`. `textStyle` applies the script's font and ×1.15 line height for `ar`/`ckb`.
  - UI kit, all from `@/components/ui`:
    - `Text {variant?: TypeVariant='body'; color?: keyof ColorTokens; weight?; align?: 'start'|'center'|'end'; tabular?; ...TextProps}`
    - `Button {title; onPress; variant?: 'primary'|'secondary'|'tertiary'|'accent'|'danger'|'ghost'; size?: 'lg'(56)|'md'(48)|'sm'(36); icon?: IconSpec; iconPosition?: 'start'|'end'; loading?; disabled?; fullWidth?; testID?}`
    - `IconButton {icon: IconSpec; onPress; accessibilityLabel (required); variant?: 'filled'|'tonal'|'plain'|'floating'; size?: 'md'(48)|'lg'(56); badge?: number}`
    - `Icon {name; set?: 'ion'|'mci'; size?; color?: keyof ColorTokens | string; flipInRTL?}`, where `IconSpec = { name: string; set?: 'ion'|'mci' }` is typed to the glyph maps.
    - `Card {variant?: 'elevated'|'outlined'|'filled'; padding?: SpacingKey; onPress?}`
    - `Chip {label; selected?; onPress?; icon?; tone?: 'neutral'|'primary'|'accent'|'success'|'warning'|'danger'; size?: 'sm'|'md'}`
    - `SegmentedControl<T extends string> {options: {value: T; label: string; icon?: IconSpec}[]; value: T; onChange(v: T)}`
    - `Badge {label?: string|number; tone?; dot?}`
    - `Avatar {name; color; uri?; size?=40; verified?}` and `AvatarStack {people: {name; color; uri?}[]; size?; max?=3}`
    - `Rating {value: number|null; count?; size?: 'sm'|'md'}` and `RatingInput {value; onChange}`
    - `ListItem {title; subtitle?; leading?; trailing?; onPress?; chevron?; destructive?}`
    - `SectionHeader {title; action?: {label; onPress}}`
    - `Divider {inset?}`
    - `TextField {label?; value; onChangeText; placeholder?; error?; hint?; leading?; trailing?; maxLength?; counter?; multiline?; direction?: 'auto'|'ltr'; ...TextInputProps}`
    - `SwitchRow {title; subtitle?; value; onValueChange; icon?}`
    - `Stepper {value; min; max; onChange; label?}`
    - `Screen {scroll?; padded?=true; edges?; keyboardAvoiding?; footer?: ReactNode (sticky, safe-area aware); refreshControl?}`
    - `ScreenHeader {title?; subtitle?; back?: boolean | (() => void); trailing?; large?; transparent?}`
    - `Sheet {visible; onClose; title?; snap?: 'auto'|'half'|'full'; footer?; children}`, a bottom sheet with drag-to-close, scrim, spring and keyboard handling.
    - `FloatingPanel {position: 'top'|'bottom'; children}`
    - `useToast().show({message; tone?: 'neutral'|'success'|'warning'|'danger'; action?: {label; onPress}; durationMs?=3000})`
    - `useConfirm()(opts: {title; message?; confirmLabel; cancelLabel?; destructive?}) → Promise<boolean>`
    - `usePrompt()(opts: {title; message?; placeholder?; maxLength?; confirmLabel; choices?: string[]}) → Promise<string|null>`
    - `useActionSheet().show({title?; options: {label; icon?: IconSpec; destructive?; onPress}[]})`
    - `Skeleton {width?; height; radius?}` and `SkeletonList {rows?=4; avatar?}`
    - `EmptyState {illustration?: IllustrationName; title; message?; action?: {label; onPress}}`
    - `ErrorState {error?: unknown; onRetry?}`, which maps `ServiceError.code` to `t('errors:<code>')`, with an offline wording for `network`
    - `ProgressBar {value: number /*0..1*/; tone?}`
    - `PressableScale` (scale 0.97 + light haptic)
    - `PlaceholderScreen {title}`
  - `Illustration {name: IllustrationName; size?}`, with `IllustrationName = 'navigate'|'community'|'rides'|'location'|'notifications'|'inbox'|'trips'|'search'|'offline'|'error'|'verified'|'safety'|'arrived'`. These are on-brand SVGs (lapis, saffron, sand), not stock art.
  - `@/i18n/format`:
    - `useFormat(): Formatters` and `createFormat(language: LanguageCode, digits: DigitsPreference): Formatters`.
    - `Formatters = { number(n, opts?: Intl.NumberFormatOptions); distance(m, opts?: { approximate?: boolean }); duration(seconds); clock(at: Date | ISODateTime); tripTime(t: LocalTime); dayLabel(d: LocalDate, now?: Date); relativeTime(iso: ISODateTime, now?: Date); currency(amount, currency?: Currency); phone(e164); plate(plate); digits(text) }`
    - `isolateLTR(text) = '⁦' + text + '⁩'`.
    - Numbers are formatted with `Intl.NumberFormat('en-US')`, then converted for Arabic-Indic display (digits → ٠–٩, `.` → `٫`, `,` → `٬`), so output is the same on every engine.
    - Digits are Arabic-Indic when `digits === 'arab'`, or when `digits === 'auto'` and the language is `ar`/`ckb`.
  - `useAppLanguage(): { language: LanguageCode; isRTL: boolean; setLanguage(l: LanguageCode): Promise<void> }`. `setLanguage` stores the choice, calls `i18n.changeLanguage`, and sets direction. On web: `<html dir lang>`. On native: `I18nManager.allowRTL(true)` and `forceRTL(isRTL)`, then, only if the direction changed, `reloadAsync()` from expo-updates (`DevSettings.reload()` in dev).
  - `haptic(kind: 'light'|'medium'|'heavy'|'success'|'warning'|'error'|'selection'|'double')`. It is a no-op on web, and `double` = two light taps 120 ms apart.
  - `AppProviders` nests GestureHandlerRootView → SafeAreaProvider → QueryClientProvider → ThemeProvider → ToastProvider/DialogProvider. It mounts `useRealtimeSync()` and keeps `i18n` language and `<html dir>` in sync with settings.
  - Root layout behaviour:
    - Load all 10 font faces with `useFonts`, and keep the splash until fonts and `useAppBootstrap().ready` are both done.
    - `Stack.Protected` shows `(onboarding)` while `nextOnboardingStep(...) !== null`. Otherwise it shows `(tabs)` and every stacked route, with the presentations from ARCHITECTURE §2.
    - `(onboarding)/index` redirects to the current step's route.
    - Tabs are NativeTabs on iOS/Android and `web-tab-bar` on web. The Inbox badge is `useUnreadCount()`.

**Steps:**
- [ ] **Step 1: Write the failing tests.**
  - `src/i18n/format.test.ts`:
    - English, `createFormat('en','auto')`:
      - `distance(42) === '40 m'`, `distance(260) === '250 m'`, `distance(1234) === '1.2 km'`, `distance(15400) === '15 km'`
      - `distance(240, {approximate:true}) === '300 m'`, `distance(30, {approximate:true}) === '100 m'`
      - `duration(8*60) === '8 min'`, `duration(65*60) === '1 h 5 min'`, `duration(20) === '1 min'`
      - `clock(new Date('2026-12-05T04:30:00Z')) === '7:30 AM'`, `tripTime('19:05') === '7:05 PM'`
      - `currency(3000) === '3,000 IQD'`
      - `phone('+9647701234567') === isolateLTR('0770 123 4567')`
      - `dayLabel('2026-12-06', new Date('2026-12-05T09:00:00Z')) === 'Tomorrow'`, and the same date relative to `2026-12-06T09:00:00Z` gives `'Today'`
      - `relativeTime` of 5 minutes ago `=== '5 min ago'`
    - Arabic, `createFormat('ar','auto')`: `distance(1234) === '١٫٢ كم'`, `clock(...) === '٧:٣٠ ص'`, `currency(3000) === '٣٬٠٠٠ د.ع'`.
    - Kurdish, `createFormat('ckb','auto')`: `clock(...) === '٧:٣٠ پ.ن'`, `currency(3000) === '٣٬٠٠٠ دینار'`.
    - `createFormat('ar','latn').distance(1234) === '1.2 كم'`.
  - `src/i18n/locales.test.ts`, for every namespace:
    - key sets are equal in en, ar and ckb, after stripping plural suffixes `_zero|_one|_two|_few|_many|_other`;
    - no empty values;
    - `{{placeholders}}` match per key;
    - no `ckb` value contains `ك` (U+0643) or `ي` (U+064A).
- [ ] **Step 2: Run them.** `npx jest src/i18n` — format fails (no module); the locales test passes trivially.
- [ ] **Step 3: Implement** `format.ts`, `use-app-language.ts`, and the `common` and `errors` JSON in 3 languages. Units, AM/PM, Today/Tomorrow, weekday and month names are `common:*` keys. `errors:<ServiceErrorCode>` has one friendly sentence per code.
- [ ] **Step 4: Run** `npx jest src/i18n` → PASS.
- [ ] **Step 5: Build** the theme, UI kit, illustrations, haptics, providers and `src/app/dev/kit.tsx`. The kit page shows every component in every state and is checked in light/dark and LTR/RTL.
  - Bottom sheet: Reanimated + gesture-handler, or `@expo/ui` BottomSheet where it supports the same API on web.
  - Respect Reduce Motion (`useReducedMotion`).
- [ ] **Step 6: Build** the app shell: root layout, guards, tabs (Drive, Rides, Inbox, Profile, with Ionicons `navigate`, `car`, `chatbubbles`, `person`), onboarding layout and redirects, and all route placeholders.
- [ ] **Step 7: Make the icon.** `scripts/make-icons.mjs` renders an SVG app mark with Playwright: a lapis rounded square with a saffron route line forming a "W"-like path (since 2026-12-27: an "A") and a dot (destination). It writes icon 1024², adaptive foreground/background/monochrome 1024², splash-icon 512², and favicon 48².
- [ ] **Step 8: Verify.**
  - `npx tsc --noEmit`, `npx jest src/i18n`, `npx expo lint`.
  - `node scripts/web-check.mjs --port 4101 --out /tmp/wm-f1 --routes "/dev/kit,/,/rides,/inbox,/profile" --lang en,ar --theme light,dark`
  - `node scripts/web-check.mjs --port 4101 --out /tmp/wm-f1b --no-build --no-demo --params wm_fresh=1 --routes "/" --lang en`, which must land on the language screen placeholder.
  - Read every PNG; kit components must look polished and correctly mirrored in Arabic.

### Task F2: Data layer and demo backend (port 4102)

**Files:**
- Create: `src/utils/{validation,privacy,geo,rate-limit,logger,id}.ts`, each with a `*.test.ts`.
- Create: `src/services/rules/{reports,reputation}.ts` + tests.
- Create: `src/services/osm/{http,osrm-routing,photon-geocoding,curated-places}.ts` + tests (fixtures in `src/services/osm/__fixtures__/`).
- Replace the stub with: `src/services/mock/{index,db,seed,names,areas,auth,profile,reports,presence,rides,chat,routing,geocoding,realtime,simulation,demo-controls}.ts` + tests.
- Create: `src/services/queries/{query-keys,use-me,use-profile,use-reports,use-presence,use-rides,use-driver,use-chat,use-places,use-routes,use-unread-count,realtime-sync,index}.ts`.
- Create: `src/services/location/{use-location-tracking,permissions,index}.ts`.
- Create: `src/services/notifications.ts`.
- Complete: `src/services/bootstrap.ts`.
- Fill: `src/i18n/locales/{en,ar,ckb}/system.json`.
- If needed, append keys to `errors.json`. F1 owns that file, so coordinate by adding keys only and never removing.

**Interfaces:**
- Consumes: the Task 0 contracts and `i18n`.
- Produces:
  - `services` (`@/services`) implementing every interface in `contracts.ts`, plus `services.demo`.
  - Utilities:
    - `normalizeIraqiPhone(input): string | null` (E.164 `+9647XXXXXXXXX`).
    - `sanitizeText(text, maxLength): string`.
    - zod schemas `schemas.*` for every input type.
    - `snapToGrid(p, cellM): LatLng`, `maskPlate(plate): string`, `maskPhone(e164): string`, `roundDistance(m, step=100)`.
    - `distanceM(a,b)`, `bearingDeg(a,b)`, `destinationPoint(p, m, bearing)`, `nearestOnLine(line, p) → {point, alongM, offsetM, segmentIndex}`, `lineLengthM(line)`, `pointAlong(line, m)`, `cellKey(p, cellM=200)`, `isInIraq(p)`.
    - `createRateLimiter(rules: {limit; windowMs}[]) → { hit(key, now?): {ok: true} | {ok: false; retryAfterS: number} }`.
    - `logger.{debug,info,warn,error}(msg, data?)`, which redacts phone numbers, tokens and codes and rounds coordinates to 2 decimals.
    - `newId(prefix)`.
  - Rules from ARCHITECTURE §10.3:
    - `REPORT_LIFETIME_MIN`, `REPORT_SUBTYPES` (the subtype lists in SPEC §5.4), `applyVote`, `shouldRemove`.
    - `REPUTATION_POINTS`, `LEVELS`, `levelForPoints`.
  - Query hooks from `@/services/queries`. Each returns a TanStack result, keys live in `qk`, and location keys use 200 m cells.
    - Profile:
      - `useMe()`, `useUpdateMe()`
      - `usePublicProfile(id)`
      - `useBlockedUsers()`, `useBlockUser()`, `useUnblockUser()`, `useReportUser()`
    - Reports and presence:
      - `useReportsNear(center, radiusM=5000)`, `useTrafficNear(center, radiusM=5000)`
      - `useCreateReport()`, `useVoteReport()` (optimistic), `useThankReport()` (optimistic), `useRemoveReport()`
      - `useNearbyUsers(center, radiusM=3000)`
    - Rider side:
      - `useNearbyDrivers(query: NearbyDriversQuery)`
      - `useDriver(id)`, `useDriverTrips(id)`, `useDriverReviews(id)`, `useTrip(id)`
      - `useRequestBooking()`, `useCancelBooking()`, `useMyBookings()`, `useBooking(id)`, `useRateBooking()`
    - Driver side:
      - `useMyDriverProfile()`, `useUpsertDriverProfile()`, `useSubmitVerification()`
      - `useMyTrips()`, `usePostTrip()`, `useUpdateTrip()`, `useCancelTrip()`
      - `useTripBookings(tripId)`, `useRespondToBooking()` (optimistic)
      - `useStartTrip()`, `useMarkPickedUp()`, `useCompleteTrip()`
      - `useLiveTrip(tripId, enabled)`
    - Chat:
      - `useThreads()`, `useThread(id)`, `useMessages(threadId)`
      - `useSendMessage(threadId)` (optimistic, `clientId`), `useMarkRead()`
      - `useOpenDirectThread()`, `useRespondToPriceOffer()`
      - `useTypingUsers(threadId): ID[]`, `useUnreadCount(): number`
    - Places and routes:
      - `usePlaceSearch(query, { near })`, which debounces 250 ms, needs at least 2 characters, and falls back to curated places on `network`.
      - `useReverseGeocode(location | null)`.
      - `useRoutes(request: RouteRequest | null)`.
    - `useRealtimeSync()`.
  - Location: `useLocationTracking({ mode: 'normal' | 'navigation' })`, which handles permission and watch and writes `useLocationStore`; `requestLocationPermission(): Promise<'granted'|'denied'>`.
  - Notifications: `scheduleRideReminders(ctx: BookingWithContext)` (20:00 the evening before, and 30 min before departure, Baghdad time), `cancelRideReminders(bookingId)`, `ensureNotificationPermission()`. All are no-ops on web. `realtime-sync` calls them when my booking becomes confirmed or cancelled, if `settings.notifications.rideReminders` is on.
  - `useAppBootstrap()`:
    - Hydrate stores, then `loadLastKnown`.
    - Seed the demo DB around the effective position on first launch.
    - Restore the session with `services.auth.getSession()`.
    - Apply web demo params: `wm_demo=1` signs in the seeded "me" (`DEMO_USER_ID`, name "Noor Hassan", phone `+9647700000000`); `driver=1` also gives "me" a verified driver profile with trips and pending requests.
    - Return `{ready}`.
- Behaviour that tests must pin (the mock enforces what the real server will):
  - **Auth:** `requestCode` returns a 6-digit `demoCode` and `resendInS: 60`. The 6th request within an hour gives `rate_limited`. A wrong code gives `code_invalid`; after 5 wrong codes `too_many_attempts` (15 min). A code older than 300 s gives `code_expired`. The session token is stored in SecureStore on native, and in AsyncStorage on web (demo only: there is no SecureStore on web).
  - **Reports:**
    - Rate limits are 1/30 s and 10/h.
    - The reporter gets +5 reputation.
    - Votes are one per user, and changing a vote replaces it.
    - Each `still_there` vote sets `expiresAt = min(expiresAt + lifetime/2, now + lifetime)`, and the reporter gets +1.
    - A report is removed when `notThere ≥ stillThere + 3`, emitting `report.removed`.
    - Expired reports are never listed.
  - **Rides:**
    - `listNearbyDrivers` returns only bases with `approxCenter` snapped to 500 m. The response never contains `exact` (walk the returned object in the test).
    - `requestBooking` with seats over the seats left gives `seats_unavailable`. A second active request by the same rider for the same trip gives `conflict`.
    - `respondToBooking(accept)` when seats are full gives `seats_unavailable`.
    - A driver viewing a `requested` booking gets the pickup snapped to 500 m, with the label set to the area name.
    - A rider gets `vehicle.plate` only when the booking is `confirmed`.
    - Accepting creates or joins the trip group thread and posts the system messages of ARCHITECTURE §10.2.
    - Drivers in the simulation accept or decline requests after 2–6 s (80% accept).
  - **Chat:**
    - The same `clientId` sent twice gives one message.
    - The 21st message within 60 s gives `rate_limited`.
    - Text is sanitised and capped at 1000 characters.
    - Accepting a `price_offer` sets `Booking.agreedPrice` and posts `system.priceAgreed`.
    - Demo drivers reply within 2–6 s with `system:` canned replies in the current language. They accept an offer of at least 2,000 IQD per seat and otherwise counter with 3,000.
  - **Presence:** 25 users drift every 3 s on a 300 m grid with rotating ids. Ghost mode sends nothing.
  - **Seed:**
    - 12 drivers with mixed Arabic/Kurdish/Latin names and `altNames`, using real neighbourhood names near the seed centre (Baghdad, Erbil, Basra, Sulaymaniyah, Mosul, Najaf, Karbala, Kirkuk, Duhok tables in `areas.ts`, falling back to generic district labels elsewhere).
    - Trips cover the next 7 Baghdad dates, and at least 8 of them are tomorrow.
    - 10 reports and 3 traffic segments.
    - 2 bookings for me: one confirmed tomorrow with an accepted 3,000 IQD per-seat offer, and one requested.
    - 3 threads.
  - **Persistence and simulation:** the DB persists to AsyncStorage, debounced 1 s and kept under 1 MB. Simulation timers pause while the app is in the background.
  - **OSM clients:**
    - OSRM: `route/v1/driving/<lng,lat;…>?steps=true&geometries=geojson&overview=full&alternatives=<bool>&annotations=false`, with an 8 s timeout. On failure it returns a fallback route: a straight-line geometry with one arrive step, duration at 30 km/h, and `source:'fallback'`.
    - Photon: `/api?q&lat&lon&limit=10&bbox=38.79,29.06,48.61,37.38&lang=<en|default>` and `/reverse`, with an 8 s timeout. Results are filtered with `isInIraq`. On failure it searches `curated-places.ts`: at least 60 well-known places across the 9 cities, with en/ar/ckb names and verified coordinates.

**Steps:**
- [ ] **Step 1: Write the failing utility tests:**
  - `normalizeIraqiPhone`:
    - `'0770 123 4567'`, `'٠٧٧٠١٢٣٤٥٦٧'`, `'+964 770 123 4567'`, `'770-123-4567'` and `'009647701234567'` all give `'+9647701234567'`;
    - `'0612345678'` and `'07701'` give `null`.
  - `sanitizeText('  hi‮there\u0007 ', 140) === 'hithere'`, and `sanitizeText('a'.repeat(2000), 1000).length === 1000`.
  - `maskPlate('Baghdad 123456') === 'Baghdad ••••56'`.
  - Two points 100 m apart inside one 500 m cell `snapToGrid` to the same point.
  - The rate limiter: `[{limit:1, windowMs:30000}]` returns `retryAfterS` 20 at 10 s.
  - The logger never prints `+9647701234567` or a token.
- [ ] **Step 2: Run** `npx jest src/utils` → FAIL. **Step 3: Implement. Step 4:** PASS.
- [ ] **Step 5: Rules tests and implementation:**
  - `levelForPoints`: 0 → newcomer, 49 → newcomer, 50 → scout (progress 0), 1500 → legend (`nextMin: null`, progress 1).
  - `applyVote` extension and cap.
  - `shouldRemove` at `notThere = stillThere + 3`.
- [ ] **Step 6: OSM client tests and implementation.** Use a recorded OSRM JSON fixture (2 steps). The route geometry is `LatLng[]`, and steps map type, modifier and exit. A `fetch` rejection gives the fallback route. A Photon fixture maps to `Place[]` with ids `osm:<type><id>`; a rejection gives curated results for "mansour".
- [ ] **Step 7: Mock backend tests and implementation**, covering every behaviour listed above. Add an integration test `src/services/mock/demo-flow.test.ts` with fake timers:
  1. sign in;
  2. list drivers near Baghdad;
  3. request a booking;
  4. after 6 s the booking is `confirmed`, or `declined` with a seeded random seed that makes it confirm;
  5. send a 2,500 IQD offer;
  6. after 6 s it is accepted, and `getBooking().booking.agreedPrice.amount === 2500`.
- [ ] **Step 8: Build** the query hooks (renderHook test: optimistic vote then rollback on error), realtime sync, location, notifications, bootstrap and `system.json`.
- [ ] **Step 9: Verify** with tsc, `npx jest src/services src/utils`, lint, and `node scripts/web-check.mjs --port 4102 --out /tmp/wm-f2 --routes "/" --lang en`. The report must have no console errors from services; seeding runs on web.

### Task F3: AppMap, native and web (port 4103)

**Files:**
- Create in `src/components/map/`: `index.ts`, `app-map.tsx` (native), `app-map.web.tsx`, `map-pin.tsx`, `user-puck.tsx`, `car-glyph.tsx`, `google-styles.ts` (light and dark JSON), `web-style.ts`, `zoom.ts` + `zoom.test.ts`, `geometry.ts` + `geometry.test.ts`.
- Create: `src/app/dev/map.tsx`.

**Interfaces:**
- Consumes: `src/components/map/types.ts` (the contract), tokens, `OSM_SERVICES`, and `Constants.expoConfig.extra.hasGoogleMapsIosKey`.
- Produces:
  - `AppMap` (props `AppMapProps`, plus `ref?: Ref<AppMapHandle>`, React 19 ref-as-prop).
  - `MapPin {icon: IconSpec; color: string; iconColor?: string; size?: 'sm'(28)|'md'(36)|'lg'(44); selected?; faded?; badge?: string|number; mine?}`, a teardrop pin, plus `MAP_PIN_ANCHOR = {x: 0.5, y: 1}`.
  - `CarGlyph {kind: 'driver'|'taxi'; heading?}`, top-down; the taxi is saffron and the driver lapis.
  - `UserPuck`.
  - `zoomForRadius(radiusM, latitude, viewportHeightPt): number`.
  - `altitudeForZoom(zoom, latitude, viewportHeightPt)` and `zoomForAltitude(...)`.
  - `circlePolygon(center, radiusM, steps=64): LatLng[]`.
  - `boundsOf(coords): Bounds`.
- Native:
  - Google provider on Android, and on iOS only with a Google key; otherwise Apple Maps (convert zoom ↔ altitude).
  - `customMapStyle` on Google: muted POIs, sand land, lapis water accents. Apple uses `userInterfaceStyle`.
  - The app always draws its own puck (`showsUserLocation={false}`).
  - Markers use `tracksViewChanges` only right after a `version` change.
  - `onPanDrag` → `onUserGesture`; `onRegionChangeComplete` → `onCameraIdle`.
- Web:
  - `await import('maplibre-gl')` and `setWorkerUrl('/maplibre-gl-worker.mjs')`.
  - The light/dark OpenFreeMap styles are tuned at load time toward the palette: land `#F6F4EF`-ish (dark `#0A0E1A`), water toward lapis, and muted POIs.
  - Markers render through React portals into `maplibregl.Marker` elements, keyed by `id` and re-rendered when `version` changes.
  - Polylines are GeoJSON line layers with casing, in `zIndex` order. Circles are fill + outline polygons.
  - Gestures from `originalEvent` fire `onUserGesture`.
  - The container is `dir="ltr"`, so the map never mirrors.
  - The attribution "© OpenStreetMap contributors" stays visible (compact).

**Steps:**
- [ ] **Step 1: Write failing tests:**
  - `zoomForRadius(1000, 33.3, 800)` is between 13 and 14.5.
  - `zoomForAltitude(altitudeForZoom(15, 33.3, 800), 33.3, 800) ≈ 15 (±0.01)`.
  - `circlePolygon(c, 500, 64)` has 65 points, first equals last, and every point is 500 m ± 1% from `c` (haversine).
  - `boundsOf` of 3 points.
- [ ] **Step 2: Run** `npx jest src/components/map` → FAIL. **Step 3: Implement. Step 4:** PASS.
- [ ] **Step 5: Build** the native and web `AppMap`, `MapPin`, `CarGlyph`, `UserPuck` and the `/dev/map` lab. The lab shows 50 pins, 5 car glyphs, a route with casing plus an alternative, 2 circles and the puck (navigating mode), with buttons for fit, animate and tilt.
- [ ] **Step 6: Verify** with tsc, jest and lint, and `node scripts/web-check.mjs --port 4103 --out /tmp/wm-f3 --routes "/dev/map" --lang en,ar --theme light,dark --wait 6000`. The map is not mirrored in Arabic, pins sit on their coordinates, and there are no console errors.

---

## Phase 2 — Features

Shared consumes for every feature task: the UI kit and `useTheme`, `useFormat`, `useAppLanguage`, `haptic`, query hooks, `useEffectiveFix`/`useLocationStore`, `AppMap` and friends, rules, `@/utils/*`, and tokens.

### Task N: Drive map, search, route preview, navigation engine and screen (port 4201)

**Files:**
- Create in `src/features/navigation/`:
  - `drive-screen.tsx`, `search-screen.tsx`, `route-preview-sheet.tsx`, `navigate-screen.tsx`, `navigation-store.ts`, `use-demo-drive.ts`
  - `components/{search-bar,quick-place-chips,map-controls,layers-sheet,nearby-chip,place-row,turn-banner,maneuver-icon,lane-guidance,nav-bottom-bar,speed-bubble,recenter-pill,reroute-banner,arrival-card,steps-list}.tsx`
  - `engine/{progress,maneuvers,instructions,camera,haptic-cues,alerts,simulator,navigate-params}.ts`, each with a test
- Replace placeholders: `src/app/(tabs)/index.tsx`, `src/app/search.tsx`, `src/app/navigate.tsx`.
- Fill: `src/i18n/locales/*/drive.json`.

**Interfaces:**
- Produces:
  - `computeProgress(route: Route, fix: Fix, prev?: NavProgress, now?: number): NavProgress`, where `NavProgress = { stepIndex; snapped: LatLng; alongM; distanceToManeuverM; distanceRemainingM; durationRemainingS; offRoute: boolean; offRouteSince?: number; arrived: boolean }`.
  - `maneuverIcon(m: Maneuver): { icon: ManeuverIconName; exit?: number }`, where `ManeuverIconName = 'depart'|'straight'|'turn-slight-left'|'turn-left'|'turn-sharp-left'|'turn-slight-right'|'turn-right'|'turn-sharp-right'|'uturn'|'roundabout'|'merge-left'|'merge-right'|'fork-left'|'fork-right'|'ramp-left'|'ramp-right'|'arrive'`.
  - `instructionFor(step): { key: string; params: Record<string, string|number> }`, with keys in `drive:maneuver.*`.
  - `zoomForSpeed(kmh): number`.
  - `hapticCue(prevDistanceM, distanceM): 'single'|'double'|null` and `shouldPulse(distanceM)`.
  - `reportsAhead(route, progress, reports, withinM=1500, corridorM=50): {report; distanceM}[]` and `reportsToConfirm(fix, reports, radiusM=80): HazardReport[]`.
  - `createRouteSimulator(route, {speedKmh=40, tickMs=1000}): { next(): FixInput | null }`.
  - `parseNavigateParams` and `buildNavigateParams` (ARCHITECTURE §10.1).
  - `useNavigationStore`: `{ destination: Place|null; routes: Route[]; selectedRouteId: string|null; setDestination(p|null); setRoutes(r); selectRoute(id); clear() }`.
  - **Integration points for R:** the drive screen builds its marker list in one place (`markers = [...nearbyMarkers]`) and has a saffron Report button whose `onPress` R wires. The navigate screen computes `reportsAhead`/`reportsToConfirm` and renders their slots.
- Behaviour (SPEC §5.2–5.3):
  - Map layers (traffic, nearby users and reports) follow `settings.map`.
  - The "N users nearby" chip.
  - Home/Work quick chips; when empty they open search to set them (`useUpdateMe`).
  - Search: recents, saved places, debounced results with distance, and "Choose on map".
  - Preview: up to 3 routes, with the selected one in lapis 7 pt and 2 pt casing, alternatives `routeAlternative` and tappable. The card shows ETA clock, duration, distance, summary and "N reports on this route", with Go, Steps, Share ETA (`Share.share` text, a native share sheet on device) and Demo drive (`IS_DEMO`).
  - Navigation:
    - Screen kept awake (`expo-keep-awake`) when `settings.map.keepScreenOn` is on.
    - Heading-up camera with ~50° pitch and the puck in the lower third via `mapPadding`.
    - The "Then" chip when within 150 m.
    - Off-route (>40 m for >5 s) reroutes from the current fix.
    - Haptics per setting.
    - Arrival (<30 m) shows the arrival card.
    - "End" asks to confirm.
    - The demo drive feeds `setSimulated` at 1 Hz and clears on exit.

**Steps:**
- [ ] **Step 1: Write failing engine tests.**
  - Fixture: a 2 km route east along latitude 33.3 from 44.4000 to 44.4215, with a left-turn step at 1 km and an arrive step.
  - `progress.test.ts`:
    - On route at 300 m: `stepIndex 0`, `distanceToManeuverM 700±10`, `distanceRemainingM 1700±10`, `offRoute false`.
    - 20 m north: `offRoute false`.
    - 50 m north at t=0/3 s/6 s: `false`/`false`/`true`.
    - At 1100 m: `stepIndex 1`.
    - 20 m before the end: `arrived true`.
    - `snapped` is less than 1 m from the line.
  - `maneuvers.test.ts`:
    - `{turn,left}` → `turn-left`, `{turn,'slight right'}` → `turn-slight-right`, `{continue,uturn}` → `uturn`, `{'new name'}` → `straight`;
    - `{roundabout, exit:2}` → `{icon:'roundabout', exit:2}`;
    - `{fork,'slight left'}` → `fork-left`, `{'off ramp',right}` → `ramp-right`, `{arrive}` → `arrive`.
  - `ManeuverIcon` rendered under RTL has no `scaleX: -1` transform.
  - `instructions.test.ts`:
    - turn left onto "Palestine St" → `{key:'drive:maneuver.turnLeft', params:{road:'Palestine St'}}`;
    - an empty road name → key `drive:maneuver.turnLeftNoRoad`.
  - `camera.test.ts`: `zoomForSpeed(0) === 17.5`, `zoomForSpeed(130) === 15`, monotonic non-increasing.
  - `haptic-cues.test.ts`: 320→290 → `single`; 290→280 → `null`; 60→45 → `double`; `shouldPulse(99)` true; `shouldPulse(100)` false.
  - `alerts.test.ts`:
    - a report 800 m ahead on the route is included with 800±20;
    - one 200 m behind is excluded;
    - one 200 m off the corridor is excluded;
    - one 1.6 km ahead is excluded;
    - `reportsToConfirm` keeps reports within 80 m that have no `myVote`.
  - `simulator.test.ts`: at 36 km/h each tick advances 10 m±0.5; the heading equals the segment bearing; the last tick is the destination, then `null`.
  - `navigate-params.test.ts`: a build/parse round-trip; `to:'abc'` gives `null`.
- [ ] **Step 2: Run** `npx jest src/features/navigation` → FAIL. **Step 3: Implement the engine. Step 4:** PASS.
- [ ] **Step 5: Build the screens and components.** The maneuver icon set is a custom SVG set: thick rounded strokes, white on lapis, never mirrored. Add `drive-screen.test.tsx`: it renders with `DEFAULT_FIX` and no permission, and shows the search bar.
- [ ] **Step 6: Verify** with tsc, jest and lint, then `node scripts/web-check.mjs --port 4201 --out /tmp/wm-n --routes "/,/search" --lang en,ar --theme light,dark`. Write a `--script` that opens search, types "Mansour", picks the first result, waits for the preview, and screenshots it. A second script presses Demo drive → Go and screenshots `/navigate` after 5 s. Check the arrows, the RTL layout and the numbers.

### Task R: Road reports and community (port 4202) — runs after N

**Files:**
- Create in `src/features/reports/`:
  - `report-sheet.tsx`, `report-tile.tsx`, `report-icons.tsx` (custom SVG glyph per type)
  - `use-report-markers.ts`, `report-detail-sheet.tsx`, `alerts-ahead-banner.tsx`, `still-there-prompt.tsx`, `use-send-report.ts`
  - `report-format.ts` + tests
- Edit (integration only): `src/features/navigation/drive-screen.tsx` and `navigate-screen.tsx`.
- Fill: `src/i18n/locales/*/reports.json`.

**Interfaces:**
- Consumes: N's integration points, `REPORT_SUBTYPES`, `REPORT_LIFETIME_MIN`, `levelForPoints`, report hooks, `MapPin`, and `reportColors`/`onReportColors`.
- Produces:
  - `ReportSheet {visible; onClose; location: LatLng; heading?; moving: boolean}`.
  - `useReportMarkers(reports, {onPress}): MapMarker[]`.
  - `ReportDetailSheet {report|null; onClose}`.
  - `AlertsAheadBanner {items: {report; distanceM}[]}`.
  - `StillTherePrompt {report|null; onAnswer(vote)}`, which auto-dismisses after 8 s.
  - `reportOpacity(report, now): number`, which is 1 when new and falls linearly to 0.55 at expiry.
  - `useSendReport(): { send(input): Promise<void> }`, with the toast "Report sent · Undo" for 4 s.
- Behaviour (SPEC §5.4):
  - Sending takes at most 2 taps from the map: tile → Send.
  - Subtypes are shown as chips.
  - The note field appears only when the speed is ≤ 10 km/h.
  - `rate_limited` shows the "Please wait a moment" toast.
  - Pins have their own colour and icon, fade with age, and carry a ring for my own reports.
  - The detail sheet shows the title, "5 min ago · 1.2 km", road, reporter alias and level, counts, Still there / Not there, Thanks, and Remove for mine.
  - Votes are optimistic.

**Steps:**
- [ ] **Step 1: Write failing tests:**
  - `reportOpacity` is 1 at creation, 0.55 at expiry, and about 0.775 at half-life.
  - The hazard subtypes order is `[hazard_object, hazard_pothole, hazard_stopped_vehicle, hazard_flood, hazard_dust, hazard_fog, hazard_construction]`.
  - With fake timers, `useSendReport`'s undo at 3 s calls `remove(id)`, and at 5 s does nothing.
  - The report sheet does not render the note field when `moving` is true.
- [ ] **Step 2: FAIL → Step 3: implement → Step 4: PASS.**
- [ ] **Step 5: Integrate into Drive and Navigate.** Navigation gets a 56 pt Report button, the alerts banner and the still-there prompt.
- [ ] **Step 6: Verify** with tsc, jest and lint, and web-check `"/"` en/ar light/dark, plus a `--script` that taps Report → Police → Send and screenshots the toast and the sheet.

### Task RR: Rides, rider side (port 4203)

**Files:**
- Create in `src/features/rides/shared/`: `driver-card.tsx`, `trip-row.tsx`, `seat-dots.tsx`, `verified-badge.tsx`, `area-circles.ts`, `price-note.tsx`, `car-line.tsx`.
- Create in `src/features/rides/rider/`:
  - `rides-screen.tsx`, `filters.ts` + test, `filters-sheet.tsx`, `drivers-map.tsx`
  - `driver-profile-screen.tsx`, `trip-details-screen.tsx`, `book-screen.tsx`
  - `booking-status-screen.tsx`, `timeline.ts` + test, `status-timeline.tsx`, `live-trip-map.tsx`, `rate-sheet.tsx`, `share-trip.ts` + test
- Create a stub `src/features/rides/driver/driver-home.tsx` (RD replaces it).
- Replace: `src/app/(tabs)/rides.tsx`, `drivers/[id].tsx`, `trips/[id].tsx`, `book/[tripId].tsx`, `bookings/[id].tsx`.
- Fill: `rides.json`, everything except the `driver.*` subtree.

**Interfaces:**
- Produces:
  - `RideFilters = { day: LocalDate; timeOfDay: TimeOfDay; minSeats: number; verifiedOnly: boolean; near: 'current'|'home' }`, `defaultFilters(now?)` and `toNearbyQuery(filters, center): NearbyDriversQuery` (radius 5000).
  - `timelineStep(booking, live?): 0|1|2|3|4|'cancelled'|'declined'`.
  - `shareTripText(ctx: BookingWithContext, fmt): string`.
  - The shared components for RD and C: `DriverCard {summary: DriverSummary; onPress}`, `TripRow {trip; onPress?; showSeats?}`, `SeatDots {total; booked}`, `VerifiedBadge`, `PriceNote`, `CarLine {vehicle; showPlate?}`, and `areaCircles(bases, colors): MapCircle[]`.
  - `(tabs)/rides.tsx` shows the segment Rider | Driver. The Driver option appears only when `useMe().data.hasDriverProfile`; otherwise there is a "Become a driver" card → `/driver/setup`. The segment persists `driverMode`, and the driver side renders `<DriverHome/>`.
- Behaviour (SPEC §5.5):
  - Upcoming rides strip.
  - Drivers near me (current location or Home), with list/map toggle and filters.
  - Driver cards never show a price ("Price: agree in chat").
  - Map areas are drawn as circles only.
  - Driver profile with sticky Message (`useOpenDirectThread` → `/chat/<id>`) and "Book a seat".
  - Trip details.
  - Booking:
    - The seats stepper is capped at the seats left.
    - The pickup pin defaults to my position or Home, with the privacy note.
    - Optional drop-off; a note of up to 140 characters.
    - The price info line.
    - Send is disabled while pending.
    - The success screen says "Request sent to <name>" and has "Open chat".
  - Booking status:
    - The timeline.
    - The agreed price ("Agreed: 3,000 IQD per seat — pay the driver directly").
    - The full plate only when confirmed.
    - Chat, Cancel (`usePrompt` with reason choices), Share, and SOS → `/safety`.
    - On the trip day, a live map with ETA and an "I'm outside" quick message.
    - Rate after completion.
    - Demo: "Simulate trip day" (`services.demo.simulateTripDay`).

**Steps:**
- [ ] **Step 1: Write failing tests:**
  - `defaultFilters(new Date('2026-12-05T22:30:00Z')).day === '2026-12-07'`, because in Baghdad it is already Dec 6 and tomorrow is Dec 7.
  - `toNearbyQuery` maps every field with `radiusM 5000`.
  - `timelineStep`: requested 0; confirmed 1; confirmed + live `driver_en_route` 2; `on_board` 3; completed 4; declined `'declined'`.
  - `shareTripText` contains the plate only when confirmed, and never contains a phone number.
- [ ] **Step 2: FAIL → Step 3: implement → Step 4: PASS.**
- [ ] **Step 5: Build the screens.** All loading, empty and error states are designed.
- [ ] **Step 6: Verify** with web-check `"/rides,/drivers/<seeded id>,/trips/<seeded id>,/bookings/<seeded id>"`. Get the ids from F2's seed module, which is deterministic. Use en/ar and light/dark, plus a `--script` that books a seat end to end.

### Task RD: Rides, driver side (port 4204) — runs after RR

**Files:**
- Create in `src/features/rides/driver/`:
  - `driver-home.tsx`, which replaces RR's stub
  - `setup/{setup-screen,step-car,step-bases,step-documents,step-review}.tsx`, `setup/setup-state.ts` + test
  - `post-trip-screen.tsx`, `post-trip-form.ts` + test
  - `manage-trip-screen.tsx`, `pickup-order.ts` + test
  - `request-row.tsx`, `rate-riders-sheet.tsx`
- Replace: `src/app/driver/setup.tsx`, `driver/post-trip.tsx`, `driver/trips/[id].tsx`.
- Fill: the `rides.json` subtree `driver.*`.

**Interfaces:**
- Consumes: RR's shared components, the driver hooks, `buildNavigateParams`, `normalizeDigits`, and `carColors`.
- Produces:
  - `pickupOrder(base: LatLng, pickups: {id; location}[]): string[]` (nearest neighbour).
  - `validateTripForm(form, vehicleSeats, now): Record<field, errorKey>`.
  - `departureOptions(date, now): LocalTime[]`, in 15-minute steps; for today it starts at the next quarter hour.
  - `templates.morningFromHome(profile, now)` and `templates.eveningFromWork(profile, now)`.
  - `normalizePlate(province, number): string`.
- Behaviour (SPEC §5.6):
  - Setup has 4 steps with progress:
    - Car: suggested models, colour swatches, year, plate (province picker + digits), seats 1–6, AC.
    - Bases: map pin for Home/Work, plus the fuzzed-circle explanation.
    - Documents: camera or gallery via `expo-image-picker`, a file input on web.
    - Review & submit: status Pending, then a restrained "Verified" confirmation about 5 s later in demo.
  - Driver home:
    - The verification banner.
    - Tomorrow's trips with seat dots and a pending badge.
    - Requests with Accept/Decline, which are optimistic and disabled when the trip is full.
    - Post a trip, and the two templates.
  - Post trip:
    - Tomorrow by default, up to 7 days ahead.
    - 15-minute times; flex 0/10/15/30.
    - From Home, Work or current location; To from search or map.
    - Seats; Saturday-first weekday repeat; note.
    - A live preview using RR's `TripRow`.
  - Manage trip:
    - Riders and requests.
    - The pickup order, which can be reordered with up/down buttons, not drag.
    - Start → `router.push({pathname:'/navigate', params: buildNavigateParams({destination, waypoints, tripId})})`.
    - Mark picked up, then Complete, then rate riders.
    - Group chat shortcut; cancel with reason.

**Steps:**
- [ ] **Step 1: Write failing tests:**
  - `pickupOrder({0,0}, [A(0,0.01), B(0,0.03), C(0,0.02)])` returns `['A','C','B']`.
  - `normalizePlate('بغداد', '١٢٣٤٥') === 'بغداد 12345'`.
  - `validateTripForm` rejects a date 8 days ahead (`errors.date`), seats above the vehicle's seats, and a time in the past for today.
  - `departureOptions(today, 07:07 Baghdad)[0] === '07:15'`.
  - `setup-state` moves forward only when the current step is valid.
- [ ] **Step 2: FAIL → Step 3: implement → Step 4: PASS.**
- [ ] **Step 5: Build the screens. Step 6: Verify** with web-check `"/rides,/driver/setup,/driver/post-trip"` and `--params driver=1` for `/rides` (driver segment), plus a script that posts a trip and accepts a request.

### Task C: Chat (port 4205)

**Files:**
- Create in `src/features/chat/`:
  - `inbox-screen.tsx`, `thread-row.tsx`, `chat-screen.tsx`, `chat-header.tsx`, `message-list.tsx`, `message-bubble.tsx`, `message-text.tsx`
  - `system-message.tsx`, `price-offer-card.tsx`, `price-offer-sheet.tsx`, `location-message.tsx`
  - `composer.tsx`, `quick-replies.tsx`, `typing-indicator.tsx`, `safety-notice.tsx`
  - `grouping.ts` + test, `safety.ts` + test, `system-text.ts` + test
- Replace: `src/app/(tabs)/inbox.tsx` and `src/app/chat/[threadId].tsx`.
- Fill: `chat.json`, including every `system.*` key in ARCHITECTURE §10.2.

**Interfaces:**
- Produces:
  - `groupMessages(messages, myId): Array<{type:'day'; date: LocalDate} | {type:'message'; message; isMine; isFirstInGroup; isLastInGroup}>`. A group is the same sender within 5 minutes, and day separators use the Baghdad date.
  - `detectCardNumber(text): boolean` (13–19 digits passing Luhn, digits normalised).
  - `splitLinks(text): {type:'text'|'link'; value}[]`.
  - `systemText(message, t, fmt): string`.
  - `PRICE_PRESETS = [1000, 2000, 3000, 5000, 10000]`.
- Behaviour (SPEC §5.7):
  - Inbox:
    - Sorted by activity.
    - Avatar, or stacked avatars for groups.
    - Trip context chip.
    - Translated previews.
    - Unread badges.
    - Long-press action sheet: mute, delete (local), block.
    - Empty illustration.
  - Chat:
    - Header with tap → `/drivers/<id>` or the profile.
    - Trip banner.
    - Bubbles: mine are lapis and theirs are surface, with correct RTL sides. Grouping and day separators.
    - ✓ / ✓✓ statuses; typing indicator.
    - Quick replies: "I'm outside", "5 minutes late", "On my way", "Where exactly?".
    - A multiline composer (1000 characters) that sends optimistically with `clientId`.
    - Price offer sheet: presets or custom, per seat/trip → a card with Accept/Decline for the receiver.
    - Share pickup location.
    - The safety notice at the top of new threads.
    - Links are plain text; tapping one confirms before opening.
    - A card number triggers a gentle warning before sending.
    - Keyboard-safe on iOS, Android and web; pinned to the newest message.
    - Menu: profile, block, report (→ `/report-user?userId=`).

**Steps:**
- [ ] **Step 1: Write failing tests:**
  - Three messages by A within 4 min, then B → `isFirstInGroup`/`isLastInGroup` flags are correct; messages on two Baghdad dates get 2 day items.
  - `detectCardNumber('4111 1111 1111 1111')` is true, `'٤١١١ ١١١١ ١١١١ ١١١١'` is true, `'0770 123 4567'` is false.
  - `splitLinks('see https://x.iq now')` gives 3 parts.
  - `systemText` resolves `system.bookingConfirmed` with `{name:'Ahmed'}` in en.
- [ ] **Step 2: FAIL → Step 3: implement → Step 4: PASS.**
- [ ] **Step 5: Build the screens. Step 6: Verify** with web-check `"/inbox,/chat/<seeded thread id>"` in en/ar and light/dark, plus a script that sends a message and a price offer and waits 7 s for the demo reply.

### Task P: Onboarding, profile, settings, safety (port 4206) — runs after C

**Files:**
- Create in `src/features/onboarding/`: `{language,welcome,phone,verify,profile-setup,permissions}-screen.tsx`, `onboarding-store.ts`, `phone-format.ts` + test, `code-input.tsx` + test.
- Create in `src/features/profile/`: `profile-screen.tsx`, `reputation-card.tsx`, `saved-places.tsx`.
- Create in `src/features/settings/`: `settings-screen.tsx`, plus `language`, `appearance`, `guidance`, `privacy`, `notifications`, `places`, `blocked`, `account` and `about` screens.
- Create in `src/features/safety/`: `safety-screen.tsx`, `trusted-contacts-screen.tsx`, `trusted-contacts.ts` + test, `report-user-screen.tsx`.
- Replace: `(onboarding)/*`, `(tabs)/profile.tsx`, `settings/*`, `safety/*` and `report-user.tsx`.
- Fill: the `onboarding`, `profile`, `settings` and `safety` JSON files.
- Consume `src/config/emergency.ts`, which the lead writes from research before this task starts.

**Interfaces:**
- Produces:
  - `formatPhoneInput(raw): string` (`'0770 123 4567'` style) and `toE164(raw): string|null`, which delegates to `normalizeIraqiPhone`.
  - `CodeInput {length: 6; value; onChange; onComplete; error?}`, with paste support and Arabic-Indic digits.
  - Trusted contacts: `loadTrustedContacts()`, `saveTrustedContacts(list)`, max 5. These use SecureStore on native and AsyncStorage on web.
  - `deleteAccountAndReset()`: `services.auth.deleteAccount()`, `settings.reset()`, `session.resetAll()` and `queryClient.clear()`, which lands on the language screen.
- Behaviour (SPEC §5.1 and §5.8):
  - Language cards with greetings; welcome slides with F1 illustrations.
  - Phone: a fixed +964 chip and formatting as you type; Send is disabled until valid.
  - Verify: 6 boxes; resend in 60 s; a shake on a wrong code; a lockout message; the demo code banner with Fill.
  - Profile setup: name 2–40, an optional photo, and rider/driver/both.
  - Permissions: never blocking.
  - Profile tab: reputation card (`levelForPoints`), driver mode entry, and the menu: Saved places, Settings, Safety centre, Invite friends (`Share.share` text with the app name), Help & feedback (short FAQ + contact line), and About.
  - Settings persist and match the settings store one-to-one.
  - Delete account confirms twice.
  - Safety:
    - SOS numbers call `tel:`.
    - Trusted contacts.
    - Share my trip (uses RR's `shareTripText` for the next confirmed booking).
    - Tips.
  - About:
    - The version.
    - The "Map data © OpenStreetMap contributors" attribution.
    - Licences.
    - Demo mode label + "Reset demo data" (`services.demo.reset()`).

**Steps:**
- [ ] **Step 1: Write failing tests:**
  - `formatPhoneInput('٠٧٧٠١٢٣٤٥٦٧') === '0770 123 4567'` and `toE164('770 123 4567') === '+9647701234567'`.
  - Pasting `'۱۲۳۴۵۶'` into `CodeInput` calls `onComplete('123456')`.
  - Saving 6 trusted contacts throws `invalid_input`.
  - `deleteAccountAndReset` leaves `nextOnboardingStep(...) === 'language'`.
- [ ] **Step 2: FAIL → Step 3: implement → Step 4: PASS.**
- [ ] **Step 5: Build the screens. Step 6: Verify:**
  - web-check `--no-demo --params wm_fresh=1 --routes "/"` with a script that walks every onboarding step in en and ar, taking a screenshot per step.
  - web-check `"/profile,/settings,/settings/privacy,/safety,/settings/about"` in en/ar and light/dark.

---

## Phase 3 — Verify

### Task V1: Static checks and screenshot matrix
- [ ] Run `npx tsc --noEmit`, `npx jest`, `npx expo lint` and `npx expo-doctor`. Fix everything; an owner fixes their own files, and the lead fixes the rest.
- [ ] Run web-check for every route in ARCHITECTURE §2, in en/ar/ckb × light/dark, at scale 1. Save the shots under `/tmp/wm-v1`. The report must have no page errors.

### Task V2: Reviews (parallel; each returns findings with file:line and severity)
- [ ] Design review against SPEC §6, using the V1 screenshots: hierarchy, spacing, consistency, polish, states, and the anti-goals.
- [ ] Language review: Arabic and Kurdish quality, glossary consistency, RTL layout, digits and bidi; this includes a `ckb` letter scan.
- [ ] Security and privacy review against SPEC §7: no exact location leaks, the masked plate and phone, sanitising, rate limits, no secrets, the logger, deep-link params, and `wm_demo` disabled outside web demo.
- [ ] Correctness review of the services, engine and hooks: races, the Review Focus items, and React Compiler purity.

### Task V3: Fix loop
- [ ] Fix confirmed findings, then re-run V1 until it is clean and the reviewers have no remaining high-severity items.

## Phase 4 — Deliver (lead)
- [ ] `README.md`: what the app is, how to run it (`npm install`, `npx expo start`, then Expo Go or a development build), and the demo tips.
- [ ] `docs/BACKEND_PLAN.md`.
- [ ] `docs/COSTS.md` (from research), with a summary for the founder.
- [ ] Name ideas. (Settled on 2026-12-27: Axiaway.)
- [ ] Screenshots (scale 2) sent to the founder.
- [ ] A zip of the source.
- [ ] A web preview, if the founder wants one hosted.
