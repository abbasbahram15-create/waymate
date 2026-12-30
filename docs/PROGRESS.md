# Progress log

Newest at the bottom. Each agent appends: task id, what was built, how it was verified, open issues.

## Task 0 — shared contracts & tooling (lead)
- Contracts: `src/services/types.ts`, `src/services/contracts.ts`, `src/components/map/types.ts`, `src/theme/tokens.ts`, `src/stores/{settings,session,location}-store.ts`, `src/utils/{time,digits}.ts`, `src/config/app.ts`, i18n plumbing (`src/i18n/index.ts`, `i18next.d.ts`, 33 namespace files).
- Stubs to be replaced by F2: `src/services/mock/index.ts`, `src/services/queries/{realtime-sync,use-unread-count}.ts`; `src/services/bootstrap.ts` already handles `?wm_demo=1&lang&theme&driver` and `?wm_fresh=1`.
- Tooling: `scripts/web-check.mjs` (export + serve + Chromium screenshots; verified: build 18 s, maplibre + OpenFreeMap tiles render), `scripts/copy-maplibre-worker.mjs` (postinstall), `jest.setup.ts` (AsyncStorage mock), tsconfig `types: [jest, node]`.
- Verified: `npx tsc --noEmit` 0 errors; `npx jest` 18/18 passing.

## F1a — formatting, language, theme, UI kit, illustrations, `/dev/kit` (port 4101)
- Built:
  - `src/i18n/format.ts` (+ `format.test.ts`): `useFormat`/`createFormat`/`getFormat`, `isolateLTR`/`isolateAuto`, plus `join()` for one-line facts.
  - `src/i18n/use-app-language.ts`: `useAppLanguage`, `setAppLanguage`, `useLanguageSync`.
  - `src/i18n/locales.test.ts`, and `common` + `errors` in en/ar/ckb.
  - `src/theme/index.tsx` (`ThemeProvider`, `useTheme`, `getTheme`, `DirectionBoundary`, `forceLTR`), plus `fonts.ts` (`FONT_ASSETS`, 10 faces) and `color.ts`.
  - `src/utils/haptics.ts`.
  - The UI kit in `src/components/ui/` (index exports every component, hook and provider; `kit.test.ts`).
  - 13 SVG illustrations in `src/components/illustrations/`.
  - `src/app/dev/kit.tsx`: own providers and fonts, language and appearance switchers.
- Verified:
  - `npx tsc --noEmit`: 0 errors (whole project at the time).
  - `npx expo lint`: clean.
  - `npx jest src/i18n src/components/ui`: 86/86.
  - `node scripts/web-check.mjs --port 4101 --out /tmp/wm-f1a --routes /dev/kit --lang en,ar --theme light,dark`: 0 console or page errors.
  - Scripted runs (`--script`) scrolled the whole page in en light, ar dark and ckb light, and opened every overlay in en/ar × light/dark. Overlays covered: bottom sheet, confirm, prompt, action sheet and toast. Switching language and theme live also works (RTL flips, no reload on web).
  - Screenshots were read and fixed: a middle dot looked like an Arabic zero, Arabic phone groups were reversed, the success tone failed AA, and the trip card repeated "Tomorrow".
- Open issues:
  - Native is not exercised here (no simulator). Still unchecked on device: sheet drag (gesture-handler v3 `usePanGesture`), haptics, the direction-change reload, and the Android Switch thumb colour.
  - Jest cannot load Reanimated 4 in this setup (worklets native module), so kit tests cover pure helpers only.
  - Kurdish names that start with a vowel show "ئ" as the avatar initial.
- Notes for F1b:
  - Mount `ToastProvider` > `DialogProvider` inside `ThemeProvider` in `AppProviders`. `DialogProvider` hosts confirm, prompt and action sheet.
  - `ThemeProvider` already syncs i18next, `<html dir lang>` and `I18nManager`; it does not reload.
  - Load fonts with `useFonts({ ...FONT_ASSETS, ...ICON_FONTS })`.
  - Tab screens use `<Screen edges={['top']}>`.
  - `ToastProvider` `bottomOffset` defaults to 72, which clears the tab bar.
  - Stacked placeholders use `PlaceholderScreen`.
  - The language screen calls `useAppLanguage().setLanguage`.
- Notes for feature tasks:
  - Build meta lines with `f.join([...])`. Never put "·" next to Arabic-Indic numbers.
  - Wrap phone and code rows in `forceLTR` (`TextField direction="ltr"` does this).
  - `Text` takes `align` start/center/end and never `fontWeight`; use the `weight` prop.
  - Ask with `useConfirm`, `usePrompt` and `useActionSheet`, and report with `useToast`. Never use `Alert`.
  - Empty states: `<EmptyState illustration=… />`. Errors: `<ErrorState error onRetry />`.

## Lead — test setup (between F1a and F1b)
- Component tests now work: Reanimated 4, worklets and gesture-handler are resolved/mocked for Jest (`jest.resolver.js`, `jest.setup.ts`, package.json `jest.setupFiles`). Verified by rendering `ThemeProvider` + `ToastProvider` + `DialogProvider` + `Button` and pressing it, plus a `useAnimatedStyle`/`withSpring` component; whole suite 270/270.
- @testing-library/react-native is v14: `render`, `fireEvent` and `act` are async — `await render(<X />)`, then query with `screen`.

## F3 — AppMap (native + web), MapPin, CarGlyph, UserPuck, `/dev/map` (port 4103)
- Built (`src/components/map/`):
  - `app-map.tsx` (native, react-native-maps): Google Maps on Android, and on iOS when `extra.hasGoogleMapsIosKey`; otherwise Apple Maps (`mutedStandard`, zoom ↔ altitude, anchors through `centerOffset`, rotated markers counter-rotated by the camera heading). Light/dark Google styles in `google-styles.ts`. The app draws its own puck (`showsUserLocation={false}`), which glides between fixes. Marker bitmaps are re-captured only for 700 ms after a `version` change (`tracksViewChanges`). `onPanDrag`/`isGesture` → `onUserGesture`; `onRegionChangeComplete` → `onCameraIdle`.
  - `app-map.web.tsx` (maplibre-gl 6, loaded on demand, worker `/maplibre-gl-worker.mjs`): OpenFreeMap styles retuned toward the palette at load time (`web-style.ts`: sand land / night-lapis, lapis water, quiet POIs, labels in the app language). React-portal markers keyed by `id`, content re-rendered only on a `version` change. Polylines with casing and circles are GeoJSON layers under the labels, in `zIndex` order. Gestures → `onUserGesture`. The container is `dir="ltr"`. A small, always-visible "© OpenStreetMap contributors" pill sits in the reading-start corner. The maplibre CSS and our own CSS are injected once.
  - `map-pin.tsx` (teardrop pin, sm/md/lg, `selected`/`faded`/`mine`/`badge`, `MAP_PIN_ANCHOR`), `car-glyph.tsx` (top-down; taxi saffron, driver lapis), `user-puck.tsx` (dot with heading cone and accuracy halo; navigating arrow), `zoom.ts`, `geometry.ts`, `shared.ts`, `colors.ts` (`withAlpha`), `index.ts`.
  - `src/app/dev/map.tsx`: 50 report pins, 5 cars, a route plus a tappable alternative with casing, 2 circles, and the navigating puck with a simulated drive. Buttons: Fit, Animate, Tilt and Drive/Stop, a Recenter pill and a light/dark switch. Long-press or right-click drops a pin. It uses no app providers and reads `?lang=` and `?theme=`.
  - `testing/maps-mock.tsx`: a Jest double for react-native-maps (host views that keep every prop, spies for the imperative calls), used by the native render tests.
- Verified:
  - `npx tsc --noEmit`: clean for the whole project at the end of my run. `npx expo lint src/components/map src/app/dev/map.tsx`: clean (no warnings).
  - `npx jest src/components/map`: 47/47.
    - 32 unit tests, including the plan's values: `zoomForRadius` 13–14.5, the altitude round trip ±0.01, a 65-point circle at 500 m ± 1%, and `boundsOf` of 3 points.
    - 15 native render tests against the double, for Apple Maps (`app-map.test.tsx`) and Google (`app-map.google.test.tsx`): cameras as altitude or zoom, the Google style per scheme, anchors and `centerOffset`, native rotation or counter-rotation, overlay order, the 700 ms `tracksViewChanges` window, puck glide and jump, camera commands queued until `mapReady`, fit padding per SDK, gesture rules (Google's flag, the Apple heuristic, once per gesture), and marker taps kept off the map's `onPress`. I mutation-checked them: every altered expectation fails.
  - Also fixed: the native puck ignored Reduce Motion (it now jumps, as on web).
  - `node scripts/web-check.mjs --port 4103 --out /tmp/wm-f3 --routes /dev/map --lang en,ar --theme light,dark --wait 6000`: 4 shots, 0 console or page errors. The map is not mirrored in Arabic, labels are in Arabic, and badge digits are Arabic-Indic.
  - Scripted interaction pass (Playwright `--script`, en/ar × light/dark): 28 of 29 checks per run, 0 errors.
    - Pins: a tap selects and deselects (the tip stays on its coordinate); a map tap deselects.
    - Dropping: right-click and a 550 ms touch hold drop a pin whose tip lands on the pointer; tapping the dropped pin removes it.
    - Routes: tapping the grey alternative selects it (the pixel turns lapis).
    - Camera: Animate (zoom 16.5 and back), Tilt (55°/35° and back), Fit (zoom 14.6).
    - Follow mode: the puck stays at the padded centre while following. A mouse drag, a touch drag, a wheel zoom or Fit each end following and show Recenter; Recenter resumes. A theme switch keeps every overlay.
    - The one check that could not run (tapping the grey original route back) has no free spot: pins' 48 pt hit areas cover that stretch.
  - Fixed during the pass:
    - A web `animateCamera` shorter than 800 ms broke maplibre's render loop (`easing: undefined`), so Tilt did nothing.
    - A mouse-wheel zoom was not reported to `onUserGesture`.
- Open issues:
  - Native iOS/Android is typecheck-verified only (no simulator). The Jest render tests check what we hand to react-native-maps, not what the SDKs draw. Still to check on a device:
    - Google styles and the Apple Maps altitude, anchor and rotation handling.
    - `tracksViewChanges` timing.
    - The puck glide (`animateMarkerToCoordinate`).
    - The Apple Maps gesture heuristic.
    - Follow-camera smoothness: native `animateCamera` eases every call, so check that 1 Hz updates do not look stop-and-go.
  - Android needs `GOOGLE_MAPS_ANDROID_KEY` at build time (`app.config.ts`), or the Android map stays blank. iOS without `GOOGLE_MAPS_IOS_KEY` uses Apple Maps.
  - OpenMapTiles has no `name:ckb`: Kurdish map labels show the local name (Kurdish in the Kurdistan Region, Arabic elsewhere).
  - `showsTraffic` is native only; the web base map has no traffic layer, so draw jams as polylines.
- How to use AppMap (feature tasks):
  - Import only from `@/components/map`. Render `<AppMap ref={mapRef} style={StyleSheet.absoluteFill} initialCamera={{ center, zoom }} colorScheme={theme.scheme} … />`.
    - `initialCamera` is read once; move the camera through the ref.
    - `mapPadding={{ top, bottom }}` = the space under your floating UI (the camera centres in the rest).
  - Zoom uses the Google scale everywhere: about 13 for a district, 15 for streets, 16.5 for navigating. `zoomForRadius(radiusM, latitude, viewportHeight)` frames a circle.
  - Markers:
    - Give each a stable `id`, a `coordinate`, `accessibilityLabel` = `t(...)`, and `onPress`. `render: () => <MapPin icon={{ set: 'mci', name: 'police-badge' }} color={reportColors.police} iconColor={onReportColors.police} selected={…} badge={f.number(n)} />` with `anchor: MAP_PIN_ANCHOR`.
    - Cars: `<CarGlyph kind="taxi" />` with `anchor: CAR_GLYPH_ANCHOR`, `rotation: heading`, `flat: true`.
    - **Change `version` whenever what `render()` draws changes** (selection, badge, language/digits, theme colours); native keeps the old bitmap otherwise.
    - Map taps on markers never reach the map's `onPress`.
  - Screen tests with a map: `jest.mock('react-native-maps', () => jest.requireActual('@/components/map/testing/maps-mock'))`.
    - Fire `layout` on your AppMap's `testID` first (the native map mounts once it has a size), then `mapReady` on `native-map` before camera commands.
    - Find `marker-<id>` (fire `press`), `polyline` and `circle` host views by testID. Assert calls on `mapCalls` and `markerCalls`, and clear them in `beforeEach`.
  - Polylines:
    - Route: `{ color: colors.primary, width: 7, outlineColor: colors.routeCasing, outlineWidth: 2, zIndex: 2 }`.
    - Alternatives: `colors.routeAlternative` with `onPress` to select one.
    - Jams: higher `zIndex`, `trafficColors`.
  - Circles: `{ center, radiusM, fillColor: withAlpha(c, 0.12), strokeColor: withAlpha(c, 0.55), strokeWidth: 1.5 }` (driver areas: never exact points).
  - Puck: `userLocation={{ coordinate: fix.coords, heading: fix.heading, accuracyM: fix.accuracyM, mode: 'navigating' | 'default' }}`. Pass a simulated fix the same way.
  - Handle: `animateCamera({ center, zoom, heading, pitch }, { durationMs })`, `fitToCoordinates(coords, { padding, maxZoom, animated })` (padding adds to `mapPadding`; ends north-up and flat), `getCamera()`.
  - Follow mode (as in `/dev/map`):
    - While `following`, call `animateCamera({ center, heading, zoom: 16.5, pitch: 50 }, { durationMs: 1000 })` per fix.
    - `onUserGesture={() => setFollowing(false)}`; overview/fit buttons should end following too. Show a Recenter pill.
    - On web, moves that continue the previous one or last ≥ 800 ms are linear, so following glides; short fresh moves ease.
  - Long press (`onLongPress`): right-click or touch hold on web. Use it for "choose on map".

## F2a — utilities, rules and the demo backend (port 4102)
- Built:
  - `src/utils/`: `validation.ts` (zod schemas for every service input, `parseInput` → `invalid_input` with `details.field`, `sanitizeText`, `normalizeIraqiPhone`; Arabic-Indic digits accepted in numbers and times), `privacy.ts` (`snapToGrid`, `maskPlate`, `maskPhone`, `roundDistance`), `geo.ts`, `rate-limit.ts` (sliding window, `hit/check/refund/reset`), `logger.ts` (redacts phones, tokens and codes, rounds coordinates) and `id.ts`, each with tests.
  - `src/services/rules/{reports,reputation}.ts` + tests.
  - `src/services/mock/`: the complete demo backend (`createMockBackend(opts)` / `createMockServices()`): auth, profile, reports, presence, rides, chat, realtime, simulation, demo controls, persistence, seed (with stable `SEED_IDS`), and temporary straight-line routing and `areas.ts` geocoding (F2b swaps in OSRM/Photon; pass `MockOptions.routing` for simulated drives).
  - `src/i18n/locales/{en,ar,ckb}/system.json`: system messages and the `demo.*` canned replies and seed texts.
  - Additive contract change: `DemoControls.ensureSeeded?` and `signInDemoUser?` (see DECISIONS).
- Verified:
  - `npx jest src/services src/utils`: 22 suites, 230 tests. The mock tests pin every behaviour in the plan's F2 list: auth limits, expiry and lockout; report rate limits, votes, extension, removal and expiry; seats, double requests, snapped pickups and plates (privacy tests walk the returned objects for `exact`, `plate`, `phone`); group threads and system messages; 2–6 s / 80 % driver decisions; chat `clientId`, 20/min, sanitising, price offers and replies in the current language; presence grid, drift, id rotation and ghost mode; blocking; 1 s debounced saves under 1 MB; timers paused in the background. `demo-flow.test.ts` runs sign-in → drivers near Baghdad → booking → confirmed after 6 s → 2,500 IQD offer → accepted, `agreedPrice.amount === 2500` (fake timers, seed 42).
  - `npx tsc --noEmit`: no errors in my files (the only error is F1's `web-tab-bar.test.tsx`). `npx eslint src/services src/utils`: clean; `npx expo lint` reports only that F1 file.
  - `node scripts/web-check.mjs --port 4102 --out /tmp/wm-f2a --routes "/" --lang en`: 0 console errors, 0 page errors, 0 failed requests. `/` still shows Expo Router's "Unmatched Route" because the root routes are F1's work in progress, so seeding on web is checked by a Jest test that runs the backend with its web defaults (AsyncStorage for the world and the token).
- Fixed during review: during the 15-minute code lockout every check (even the right code) now answers `too_many_attempts` with the wait, not `code_expired`; `chat.listThreads` hides direct chats with people I blocked; a simulated answer on its way is dropped if either side blocks; trip-posted rider requests are now deterministic per seed.
- Open issues:
  - `ChatThread.title` is not filled by the mock: build group titles in the UI from the trip ("Tomorrow 07:30 · Karrada → Mansour") with `@/i18n/format`.
  - `listMessages` pages by `createdAt` (`before`); the real backend should page by `(createdAt, id)` so messages in the same millisecond are never skipped.
  - A booking decision a simulated driver makes after I blocked them still lands in our (hidden) direct chat.
- How to use (F2b and feature tasks):
  - Bootstrap: `await services.demo?.ensureSeeded?.(position)` once, then `getSession()`; `?wm_demo=1` → `services.demo.signInDemoUser({ driver })`. Deep links and screenshot scripts can use `SEED_IDS` (trips, bookings, threads) from `src/services/mock`.
  - Errors: `ServiceError.code` → `errors:<code>`; forms read `details.field`; `rate_limited` / `too_many_attempts` carry `retryAfterS`; `code_invalid` carries `details.attemptsLeft`; `seats_unavailable` carries `details.seatsLeft`; a double booking `conflict` carries `details.bookingId`.
  - Demo texts (canned replies, seeded chats, area names) are resolved in the current language when read: refetch chats, drivers and places when the language changes.
  - Realtime events: `report.upserted/removed`, `traffic.updated`, `presence.updated` (only while someone listens), `message.upserted`, `thread.upserted`, `typing`, `booking.upserted`, `trip.upserted`, `live.updated`, `me.updated`.
  - Tests: `src/services/mock/test-helpers.ts` (`testBackend`, `signedInBackend`, `driverBackend`, `expectServiceError`, `recordEvents`, `memoryStorage`, `pathsEndingWith`) with `jest.useFakeTimers({ now: THURSDAY_NOON })`.

## F1b — app shell, guards, tabs, route placeholders, app icon (port 4101)
- Built:
  - `src/app/_layout.tsx`: fonts (`FONT_ASSETS` + `ICON_FONTS`), `useAppBootstrap()`, splash held until both are done (8 s cap; a failed font falls back to the system font), then `AppProviders` + `RootStack`.
  - `src/providers/app-providers.tsx`: gesture root → safe area (only if missing) → React Query → `ThemeProvider` → navigation theme, status bar and `expo-system-ui` background from the tokens → `ToastProvider` → `DialogProvider`, plus `useRealtimeSync()`.
  - `src/components/navigation/`: `root-stack.tsx` (guards with `Stack.Protected`, `APP_ROUTES` with the §2 presentations, `anchor: '(tabs)'`, iOS sheet insets and modal dialog hosts in `screenLayout`), `onboarding.ts` (`useOnboardingStep`, `onboardingHref`), `onboarding-redirect.tsx`, `tab-items.ts`, `web-tab-bar.tsx`.
  - `(tabs)/_layout.tsx` (NativeTabs: Ionicons navigate/car/chatbubbles/person, outlined → filled, Inbox badge from `useUnreadCount()`), `(tabs)/_layout.web.tsx` (JS tabs + `WebTabBar`), `(onboarding)/_layout.tsx` and `index.tsx` (redirect to the current step), `+not-found.tsx` (→ `/`), and all 33 route files of ARCHITECTURE §2 as `PlaceholderScreen`s (each names its owner). `/dev/kit` and `/dev/map` stay reachable in demo builds.
  - `common.json` (en/ar/ckb): `tabs.*`, `screens.*`. `PlaceholderScreen`: optional `variant`, `illustration`, `edges`.
  - `scripts/make-icons.mjs` and new `assets/images/{icon,android-icon-foreground,android-icon-background,android-icon-monochrome,splash-icon,favicon}.png` (1024², 1024² ×3, 512², 48²).
- Verified:
  - `npx tsc --noEmit` and `npx expo lint`: clean (whole project). `npx jest`: 36 suites, 419 tests; mine: `npx jest src/components/navigation` 4 suites, 31 tests.
    - `root-stack.test.tsx` (route tree with stand-in screens): first launch → `/language`; resume at phone and at profile setup; done → Drive; signed-out deep links (`/bookings/b1`, `/rides`) → onboarding; done users kept out of `/language`; a deep link opens over the tabs and Back returns to `/`; finishing onboarding and signing out leave no stale screens (`canGoBack` false); `/dev/kit` reachable in demo; unknown URL → `/`; every file in `src/app` is declared, and nothing else.
    - `app-shell.test.tsx`: the real onboarding and web tabs layouts: tab presses navigate, `/inbox` selects Inbox, unread count on the tab. `web-tab-bar.test.tsx`: order, selection, `tabPress` events, badge, Arabic-Indic digits. `root-layout.test.tsx`: the real `_layout.tsx` waits for fonts and bootstrap, goes on after a font error, and gives up after 8 s (each mutation-checked).
  - `node scripts/web-check.mjs --port 4101 --out /tmp/wm-f1b --routes "/,/rides,/inbox,/profile,/dev/kit" --lang en,ar --theme light,dark`: 20 shots, 0 console/page errors, 0 failed requests. Arabic mirrors the tab order and the Back chevron.
  - `… --no-build --no-demo --params wm_fresh=1 --routes "/" --lang en`: lands on `/language` (placeholder), 0 errors.
  - Scripted pass (en/ar): tab presses change the URL and `aria-selected`; `/settings/privacy`, `/search` and `/chat/t1` show Back, which returns to `/` with the tab bar; `/no-such-page` and `/language` (when done) → `/`. 36/36 checks.
  - Icons checked on a preview sheet: iOS mask at 180 and 60 px, Android circle and squircle masks, themed (monochrome), splash at 96 dp on sand and night, favicon.
- Open issues:
  - Native is typecheck-only here (no simulator). To check on devices: NativeTabs look (iOS 26 glass, Android Material), tab label font and badge colours, iOS sheet insets and dialogs inside modals, splash fade, adaptive and themed icons.
  - iOS: toasts are drawn under native modals (the toast layer is a plain view at the root). In-modal feedback should be inline for now. Fix idea for the kit: render the toast layer in react-native-screens `FullWindowOverlay`, mounted only while a toast shows, with `unstable_accessibilityContainerViewIsModal={false}`.
  - Web a11y: kit components (`Button`, `Chip`, `SegmentedControl`, `IconButton`, `ListItem`, `SwitchRow`, `TextField`, prompt choices) pass `accessibilityState`, which react-native-web 0.21 drops, so selected/disabled/checked/busy are not announced on web. Use `aria-selected`/`aria-disabled`/`aria-checked`/`aria-busy` (also work on native).
  - `/dev/kit` still mounts its own providers and fonts (harmless now that the root has them; its comment is out of date).
  - A fresh install stops at the language placeholder until P builds onboarding (`?wm_demo=1` skips it on web).
- Notes for feature tasks:
  - New route file → add it to `APP_ROUTES` in `src/components/navigation/root-stack.tsx` (the route-table test fails otherwise). Replace the placeholder body; keep the file.
  - Onboarding (P): steps navigate themselves (`router.push`/`replace(onboardingHref(step))`; `useOnboardingStep()` gives the next one). Completing the last step (`markPermissionsSeen`) switches to the tabs by itself, and signing out returns to onboarding by itself; do not navigate there. After an RTL reload, `/` reopens the current step.
  - Tab screens: `<Screen edges={['top']}>`. On iOS they extend under the tab bar (the first scroll view gets automatic insets; fixed bottom UI must clear the bar, e.g. a nested `SafeAreaProvider` measures the screen's own safe area). On Android and web the screen ends above the bar.
  - Inside sheets (iOS `modal`, form sheets) `useSafeAreaInsets().top` is 0, so `<Screen>` adds no status-bar gap. `useConfirm`/`usePrompt`/`useActionSheet` work in iOS modals; for toasts see the open issue (show the "done" toast right before closing a modal: it survives the dismissal).
  - The tab bar's Inbox count is `useUnreadCount()`; `useRealtimeSync()` is mounted once in `AppProviders`.
  - `node scripts/make-icons.mjs` regenerates every icon from the tokens.

## F3 fix pass — reviewer findings (port 4103)
- Fixed (all five findings were real):
  - (major) A native tap on a route no longer also counts as a map tap. The line's handler stops propagation, the map's `onPress` takes only plain taps with a coordinate, and on Apple Maps a map tap within 300 ms of a line tap is dropped (MapKit reports both). Only tappable lines get a press handler. The Jest double now replays each SDK's events (Android, iOS Google, Apple).
  - Dark web map labels: names keep their spelling (no capitals-only text, no letter spacing), bare road numbers are hidden, side-street names start at zoom 15 as in the light style, and fixed name sizes below 12 px are raised to 12.
  - `MapPin` touch area: new `minTouchSize` (default `layout.minTouch`, `layout.navTouch` while navigating). sm is now 48 × 48 (was 48 × 42); the lab uses `navTouch` while driving.
  - `MapPin` badge numbers use the app's digits, `99+` above 99.
  - Apple Maps with `mapPadding`: the camera centre now lands in the middle of the padded area whichever way MapKit centres (measured once at run time, see DECISIONS), camera reads come back through `coordinateForPoint`, a padding change re-sends the camera, and fits are computed by `AppMap`.
- Verified:
  - `npx jest src/components/map`: 7 suites, 78/78 (was 47). New: route taps per SDK; Apple centring for both MapKit behaviours (initial camera, moves, read-back, padding change, fits); `camera-offset.test.ts` (tilted views against the closed form, round trip < 1 cm); `centerForBounds`; `map-pin.test.tsx` (touch box ≥ the minimum for every size and state, ٧/٩٩+ in Arabic, Latin digits when chosen); the label rules. The route-tap and label tests failed before the fixes.
  - The tuned OpenFreeMap "liberty" and "dark" styles (en/ar/ckb) pass maplibre's style validator, and the street-name expression gives nothing for side streets at zoom 14 and the name at 15 (scratch check, not committed).
  - `npx tsc --noEmit`: 0 errors (whole project). `npx expo lint src/components/map src/app/dev/map.tsx`: clean.
  - `node scripts/web-check.mjs --port 4103 --out /tmp/wm-f3-fix --routes /dev/map --lang en,ar --theme light,dark --wait 6000`: 4 shots, 0 errors. Dark: names in normal case at a readable size, no bare numbers or house-numbering names at zoom 14. Badges: 99+ / ٩٩+, Arabic-Indic digits in Arabic. Light as before.
- Open issues (device only): which way MapKit centres with layout margins (both are handled and tested against the double), Apple's line-tap/map-tap order, and that route taps never reach `onPress` on real Google Maps.
- Note for feature tasks: pass badge counts as numbers (`badge={count}`), not `f.number(count)` as my first note said; a string is shown as given, without the `99+` cap. Use `minTouchSize={layout.navTouch}` on pins while navigating.

## F1 fix pass — reviewer findings (port 4101)
- Fixed (all 13 findings were real):
  - (critical) English on an Arabic/Kurdish phone ran right to left: both native direction flags are now written from the app language, and the root layout reloads once at launch when the session's direction disagrees (guarded against reload loops).
  - (major) iOS toasts show above native modals and form sheets (`FullWindowOverlay`, mounted only while a toast is up).
  - (major) Web screen readers now hear kit state: `aria-checked/selected/pressed/busy/disabled/value*` in Button, Chip, IconButton, ListItem, TextField, SwitchRow, SegmentedControl, prompt choices, ProgressBar, Stepper and RatingInput. Chips and icon buttons are toggles only when `selected` is given.
  - (major) Web keyboard (APG patterns, arrows mirrored in RTL): SwitchRow is one Tab stop (web draws the switch itself) and toggles with Space/Enter; SegmentedControl is a tab list with a roving Tab stop, arrows, Home/End; prompt choices are a radio group (picking "Other" by keyboard keeps the focus on the choices); Stepper is a spin button and RatingInput a slider, their buttons and stars out of the Tab order. New `src/components/ui/keyboard.ts` and `roving-focus.tsx`.
  - (major) Toasts: the action is reachable by VoiceOver/TalkBack, the message is announced, and a toast with an action stays ≥ 10 s while a screen reader is on.
  - (major) Slow start-up: the guarded stack waits until the session is known; after the 8 s splash limit a launch screen shows (Try again after 12 s more) instead of an onboarding step.
  - (minor) Kurdish dates use full weekday names.
  - Nits: Kurdish Appearance «ڕووخسار» and Privacy «تایبەتێتی»; `code_invalid` no longer mentions an SMS; `ScreenHeader back` shows Back only when there is history (no more `router.replace('/')`); `/dev/kit` runs under the root providers (comment updated, `f.number(3)`); FloatingPanel centres on wide screens; Kurdish names starting with «ئ» get «ئا»/«ئە»/«ئێ»/«ئۆ» initials.
  - Also: RatingInput reads "Your rating, 4 stars" (new `common:a11y.yourRating`); segment focus rings follow the pill shape.
- Verified:
  - `npx tsc --noEmit`: 0 errors; `npx expo lint`: clean; `npx jest`: 53 suites, 595 tests (whole project). Mine: `npx jest src/theme src/components/ui src/components/illustrations src/components/navigation src/i18n src/utils/haptics src/providers src/app`: 11 suites, 168 tests. New: `keyboard.test.ts`; `controls.test.tsx` (switch row, tabs, toggle vs plain chips/icon buttons, busy button, progress/stepper/rating values, prompt radios, `ScreenHeader` Back with `renderRouter`, mutation-checked); the «ئ» case in `kit.test.ts`.
  - `node scripts/web-check.mjs --port 4101 --out /tmp/wm-f1-fix --routes "/dev/kit,/,/rides,/inbox,/profile,/settings,/settings/privacy" --lang en,ar,ckb --theme light,dark`: 42 shots, 0 console/page errors, 0 failed requests. `/dev/kit` scrolled through in all six language/theme pairs: switches, chips, segments, stepper, stars, panel and header mirror correctly. `--no-demo --params wm_fresh=1`: `/language`, no Back.
  - Keyboard probe on `/dev/kit` (Chromium, en and ar): no checkbox inputs; Space/Enter toggle a switch row without scrolling; disabled row ignored; arrows/Home move selection and focus between tabs (Left = next in Arabic); one Tab stop per tab list; `aria-pressed` flips on chip click; slider/spin button keys change `aria-valuenow`, value text in Arabic-Indic digits; busy button `aria-busy`; radios roving with `aria-checked`, Tab from "Other" reaches the text field, Escape closes; FloatingPanel 420/420 px margins in a 1400 px map. Focus rings visible in both themes.
- Open issues:
  - In the current tree every signed-in demo route on web ends at `/phone`: F2's `src/services/query-client.ts` signs out on `unauthorized`, and the Task 0 `useAppBootstrap` marks the demo user signed in without a mock-backend session, so the Inbox badge query fails and signs the user out. For F2 (finishing the bootstrap fixes it). F1's routing is covered by the Jest route tests meanwhile.
  - Native checks need devices: English UI on an Arabic phone (one reload, then LTR), a toast over an iOS form sheet, VoiceOver/TalkBack on toast actions, switch rows and the rating/stepper.
- Notes for feature tasks:
  - `Chip`/`IconButton`: pass `selected` only for toggles (filters, map layers); leave it out for actions.
  - `ScreenHeader back` (true) reads the navigation history: in Jest render screens with `renderRouter` (expo-router/testing-library) or mock `useCanGoBack`/`useIsFocused`.
  - Give every `ProgressBar` an `accessibilityLabel`. `RatingInput` takes an optional `accessibilityLabel`.
  - Custom option groups: reuse `@/components/ui/keyboard` and `@/components/ui/roving-focus` (internal to the kit, not in the barrel); use `aria-*` props for state, not `accessibilityState`.

## F2b — OSM services, query hooks, realtime sync, notifications, location, bootstrap (port 4102)
- Built:
  - `src/services/osm/` (step 6): `http.ts` (the app's only `fetch`: 8 s timeout, User-Agent on native, 100-entry / 5-min cache, in-flight de-duplication; failures → `network` with `details.reason`), `osrm-routing.ts` (car routes, alternatives, turn steps; `NoRoute`/`NoSegment` → `not_found`; unreachable → a straight-line estimate with `source: 'fallback'`), `photon-geocoding.ts` (search and reverse limited to Iraq, ids `osm:<N|W|R><id>`, curated matches first), `curated-places.ts` (99 places in nine cities with en/ar/ckb names, checked against OSM on 2026-12-05). Tests use responses recorded from the live services (`__fixtures__`). `src/services/index.ts` gives the demo backend OSRM routing and Photon search (new `MockOptions.geocoding`; the backend's own geocoding answers from the curated places and areas).
  - `src/services/queries/` (step 8): every hook in the plan, from `@/services/queries`: profile, reports (optimistic vote/thank), presence, rider side, driver side (optimistic accept/decline), chat (optimistic send, `resendInput`, typing, pages of 50), `useUnreadCount`, places (curated places when offline), routes. `realtime-sync.ts` (`useRealtimeSync`): realtime events patch the cache; a language change refetches backend data; a user change drops it; ride reminders follow my confirmed bookings, trip changes, sign-out and the setting. `query-client.ts`: `unauthorized` signs out.
  - `src/services/notifications.ts`: local ride reminders at 20:00 the evening before and 30 min before departure (Baghdad time), fixed ids per booking, never prompts, never a sound (a banner, and on Android a vibration), no-op on web; texts in `system.json` `notifications.*` (en/ar/ckb); the Android channel is named in the app language and renamed with it.
  - `src/services/location/` (step 9): `useLocationTracking({ mode, enabled })`, `requestLocationPermission()`, `refreshLocationPermission()`, `locationPermissionDetails()`, `useCurrentPosition()`.
  - `src/services/bootstrap.ts`: the full start-up behind the unchanged `useAppBootstrap(): { ready }` (order and rules in DECISIONS): settings and session → last known position → `wm_fresh` wipe → screenshot params → demo world seeded around the last known position or Baghdad → `wm_demo` sign-in through the demo backend (`&driver=1`: verified driver with tomorrow's trips and rider requests, in driver mode) or session restore → notification setup and permission state in the background. A step gives up after 8 s; a demo world built on a guess moves once to the user's first GPS fix.
- Verified:
  - `npx tsc --noEmit`: 0 errors; `npx expo lint`: clean (whole project). `npx jest src/services src/utils`: 36 suites, 345 tests (F2a's 230 included), no console output. Mine:
    - osm: HTTP timeout, cache, de-duplication and error reasons; OSRM roundabout exit, via legs, fallback, `NoRoute`; Photon Iraq filter (an Abadan, Iran result is dropped), ids, curated boost, offline; curated names use Kurdish letters in Kurdish.
    - queries (`renderHook`): an optimistic vote rolled back on error; an optimistic chat send (failed → `failed`, resent twice → one message); an optimistic booking accept rolled back to the exact previous copy on `seats_unavailable`; realtime-sync (19), place search (10), typing (4), unread count (2).
    - `location.test.tsx` (12: denied → no prompt, no watch, the default fix at Tahrir Square; last known; one shared watch per mode; background stop; web prompt timeout), `notifications.test.ts` (14), `bootstrap.test.ts` (16: first launch, last-known centre, session restore and invalid token, failing and hanging steps, `wm_demo`/`driver=1`/`wm_fresh`, relocation rules, runs once).
    - Mutation checks (each behaviour broken on purpose; its test failed every time): bootstrap 14/14, notifications 15/15, realtime-sync 5/5, place search 5/5, chat/driver 5/5.
  - `node scripts/web-check.mjs --port 4102 --out /tmp/wm-f2b --routes "/,/rides" --lang en,ar --theme light,dark`: 8 shots, 0 console/page errors, 0 failed requests. `/rides` stays on `/rides`: the demo user now has a real backend session, so F1's "every signed-in demo route ends at `/phone`" is gone. Inbox badge 1 / ١ from the seeded chats.
  - Same routes with `--params driver=1` and a probe script reading the stored demo data: verified driver (4 seats), trips tomorrow 07:45 and 16:30, one confirmed rider and two requests, session in driver mode, language and theme applied; 0 errors; Inbox badge 5 / ٥.
  - Final run on the finished tree, `--out /tmp/wm-f2b/final --lang en,ar,ckb --theme light,dark`: 12 shots, 0 errors; Kurdish mirrored, badge ١.
- Fixed while checking: Android posted the reminders silently (no heads-up banner, no vibration), because expo-notifications marks a notification that neither sounds nor vibrates as silent whatever the channel says. Reminders now carry a vibration pattern, and the foreground handler allows "sound" for ride reminders on Android only (they have no sound, so only the banner and the vibration come through).
- Open issues:
  - Reminder taps: `data.url` is `/bookings/<id>`; the root layout (F1) still has to open it (expo-notifications response listener, and the last response on a cold start).
  - Native is typecheck and Jest only. Check on devices: the reminder banner and vibration without sound (Android heads-up, iOS banner), the channel name in the system settings after a language change, tracking in both modes, stop/restart around the background, permission prompts.
  - "Approximate location" (iOS precise location off, Android coarse only) gives fixes kilometres off; nothing tells the user yet (navigation feature).
  - The web-check browser always reports a point in Baghdad, so moving the demo world to the first fix is covered by Jest only. A demo world moves only within 10 minutes of being built; after that it stays until `?wm_fresh=1` or a reset.
- Notes for feature tasks:
  - Data comes from the `@/services/queries` hooks. Mutations the plan wants instant (votes, thanks, booking replies, chat sends) update the cache first and roll back by themselves on error: just show the `errors:<code>` toast.
  - Location: call `useLocationTracking()` in each screen that shows the user (`{ mode: 'navigation' }` while guiding) and read `useCurrentPosition()` (last known, then Baghdad, until a fix arrives). Ask with `requestLocationPermission()` from a button; when `(await locationPermissionDetails())?.canAskAgain === false`, offer "Open settings" instead.
  - Places: `usePlaceSearch(query, { near })` → `{ places, offline }` (show a hint when `offline`: curated places only). For a moving position use `useReverseGeocode(cellCenter(position))`.
  - Routes: `useRoutes(request)`; `route.source === 'fallback'` is a straight-line estimate (say so); `not_found` means no road joins the points.
  - Chat: a failed send stays in the list with `status: 'failed'`; Retry = `useSendMessage(threadId).mutate(resendInput(message))`. Typing: `useTypingUsers(threadId)`.
  - Reminders need nothing from screens; the permissions screen asks with `ensureNotificationPermission()` (`@/services/notifications`).
  - To refetch backend data without refetching OSM routes and places: `queryClient.invalidateQueries({ predicate: isBackendQuery })` (`@/services/queries/query-keys`).
  - Tests: `src/services/queries/testing.tsx` (`queryWrapper()`, `clearTestClients()` in `afterEach`) with `renderHook`, plus `src/services/mock/test-helpers.ts`.
  - Screenshots: `?wm_demo=1&driver=1` = the demo driver with tomorrow's trips and two requests (`SEED_IDS.myDriver`).

## F3 fix pass 2 — reviewer nits (port 4103)
- Findings 1–5 were already fixed on disk (first fix pass above). This pass handled nits 6–12:
  - (6) Web long press: maplibre 6.21 already turns one finger held still for 500 ms into a `contextmenu` event, so our own 550 ms timer reported every touch long press twice. While checking, two more bugs showed up: a long press on a pin also dropped a map pin, and the click iOS Safari may send when the finger lifts counted as a map tap. Now the map uses maplibre's long press only: once per touch, never for a finger on a marker; a click within 400 ms after the long-press finger lifts is ignored; without `onLongPress` a held finger stays a tap. Right click still works.
  - (7) The user puck lies on a tilted map in every mode (web pitch alignment `map`, Google `flat`), like the accuracy halo around it. Apple Maps annotations always face the screen.
  - (8) One overlay draw order on every map (`overlayDrawOrder` in `shared.ts`: `zIndex`, a circle under a line of the same `zIndex`, then the order given). Apple Maps drew every circle under every line; now it adds them in that order, and the accuracy halo is the last child of a keyed overlay group, so Apple draws it on top and adds it again when the others remount. Keys are `circle:<id>`/`line:<id>`, so a circle and a line may share an id.
  - (9) The react-dom import keeps `@ts-ignore` (not `@ts-expect-error`), with a typed local `createPortal` and a comment saying why. (10) Lab comment fixed.
  - (11) Native pin labels and (12) Apple camera timing: confirmed in the react-native-maps 1.29 sources and documented in the code; they need a device (open issues below).
  - Lab (`/dev/map`): the default puck with a 40 m accuracy halo while standing (navigating puck while driving), a long-press counter in the readout, toggle buttons expose their state (`aria-pressed` on web).
- Verified:
  - `npx tsc --noEmit`: 0 errors (whole project). `npx expo lint`: clean (whole project). `npx jest src/components/map src/app/dev`: 7 suites, 79/79. New: Apple draw order with circles and lines mixed by `zIndex` and the halo last, also after the overlays change (mutation-checked: the halo outside the group, or circles first, fails); Google puck `flat` in default mode. The Jest double records when each overlay was added (`insertedAt`).
  - `node scripts/web-check.mjs --port 4103 --out /tmp/wm-f3-fix --routes /dev/map --lang en,ar,ckb --theme light,dark --wait 6000`: 6 shots, 0 errors. Map not mirrored, Arabic-Indic digits, ٩٩+, header and buttons mirrored in Arabic and Kurdish.
  - New scripted pass (`--script`, CDP touch events, en/ar × light/dark): 18/18 per run. A touch long press is reported once with the pin tip under the finger; the click after it leaves the selected pin selected and a later click deselects; a long press on a pin is not the map's; right click is a long press; the default puck is upright on a flat map and lies on a tilted one; the halo shows when zoomed in; Tilt reports `aria-pressed`; the navigating puck lies on the tilted map. Against the old code the same script counted each touch hold twice, counted a hold on a pin, and the click after a hold deselected the pin. The first F3 script still gives 28/29 per run (the same unrunnable route tap).
- Open issues (device only; add to the F3 checklist):
  - Apple Maps: react-native-maps removes and re-adds an overlay whenever one of its props changes, which puts it on top, so a changed route can cover the halo or a higher zone until the halo moves with the next fix or the overlays are reordered.
  - Apple Maps ignores the `animateCamera` duration (MapKit's own timing): check follow mode for stop-and-go; the remedy would be a JS-driven camera.
  - Puck glide: Apple drops a new glide while one is running (1 s glides at 1 Hz fixes may skip fixes), iOS Google has no marker animation (the puck jumps), Android eases. The halo moves to each fix at once, up to 1 s ahead of the gliding puck (accepted).
  - Native pins: react-native-maps 1.29 does not pass `accessibilityLabel` to the native marker, so VoiceOver and TalkBack probably read nothing for a pin (web does). A `title` would be read but opens a callout. Remedy after a device check: a small patch (Apple: the annotation view's label; Android: `Marker.setContentDescription`).
- Notes for feature tasks:
  - Web long press = right click or a 500 ms finger hold, reported once, never on markers. Screens with pins should also list what the pins show (for screen readers on phones).
  - Overlay `zIndex` now means the same on every map; a circle sits under a line of the same `zIndex`.

## F2 fix pass (continuation)
- F1-F4 (earlier run): realtime booking plate, bootstrap saved-state wait, cache holds against refetch races, OSM timeout racing fetch and json.
- F5 vote flip no longer farms reputation or extends expiry (per-voter `confirmedBy`, point taken back when a "still there" is replaced); F6 realtime report events only go out when the report is visible to this user (blocked reporters never reach the map); F7 a custom trip start stores the area name, not the typed label; F8 the demo world follows the first GPS fix only if the user has made no content in it (`DemoControls.relocateUnused`, `seed.used`); F9 `respondToPriceOffer` and report vote/thank refuse blocked people; F10 report views show the reporter's real id only to the reporter, others get an opaque per-report handle that `profile.block` and `profile.reportUser` accept; F11 mock routing header rewritten.
- Item 12: `useNotificationTapRouting(enabled)` in `src/services/notifications.ts` opens `/bookings/<id>` on a notification tap and for the tap that launched the app (validated id, retries until the navigator is mounted, no-op on web); called once in `src/app/_layout.tsx`.
- Verified: each fix has a test (reports, rides-driver, chat, bootstrap, notification-tap); `npx jest src/services src/stores` 30 suites / 271 tests pass; `tsc` and `expo lint` clean for services, stores and the layout; web smoke check (/ and /rides) starts with no errors.

## Lead — note for Phase 2 (2026-12-14)
- Reports: to tell whether a report is the viewer's own, use the view's `mine` flag. Never compare `reporter.id` with the user's id: other viewers get an opaque per-report handle (`reporter:<reportId>`). Pass that handle as-is to block / report-user; the mock resolves it.
- Notification taps already open `/bookings/<id>` (`useNotificationTapRouting` in `src/services/notifications.ts`, called from the root layout). Booking screens do not need their own listener.

## C — Chat: Inbox tab and chat screen (port 4205)
- Built (`src/features/chat/`):
  - `inbox-screen.tsx`, `thread-row.tsx`: sorted by activity, avatar or stacked avatars, trip context line, translated previews (`message-preview.ts`), unread badges, muted icon, long-press (and a11y action) sheet with mute, delete (this phone only) and block, skeleton / empty / error / offline-banner states, pull to refresh.
  - `chat-screen.tsx`, `chat-header.tsx` (header + trip banner + menu: profile, trip, block/unblock, report → `/report-user?userId=`), `message-list.tsx` (inverted list pinned to newest, Baghdad day separators, older pages on scroll, "go to newest" button that says "New messages" when something arrived while scrolled up), `message-bubble.tsx`, `message-text.tsx`, `system-message.tsx`, `price-offer-card.tsx`, `price-offer-sheet.tsx`, `location-message.tsx`, `composer.tsx`, `quick-replies.tsx`, `typing-indicator.tsx`, `safety-notice.tsx`, `person-sheet.tsx` (non-drivers have no profile route, so a small sheet).
  - Pure logic with tests: `grouping.ts`, `safety.ts`, `system-text.ts`; `constants.ts` (`PRICE_PRESETS`), `names.ts`, `trip-context.ts`.
  - Offline-safe sending: `outbox-store.ts` (persisted), `use-send.ts` (`useChatSend`). A message is written to the outbox before the request goes out, removed only when the server confirms, and shows as "Not sent · Tap to retry" (bubble or button) if it fails. It survives leaving the screen and restarting the app; retry reuses the `clientId`, taps while sending are ignored, so it is never sent twice. The outbox is cleared on sign-out.
  - `thread-prefs-store.ts` (persisted per device): muted chats and chats deleted locally (they reappear with a newer message).
  - Route files `src/app/(tabs)/inbox.tsx`, `src/app/chat/[threadId].tsx` replaced.
  - i18n: `chat.json` in en/ar/ckb, including every `system.*` key of ARCHITECTURE §10.2 (`system.bookingRequested` … `system.pickedUp`, plus `system.tripCancelledReason`, `system.someone`, `system.unknown`).
- Verified:
  - `npx jest src/features/chat`: 5 suites, 25 tests (grouping incl. Baghdad midnight, card number in 3 digit scripts, links, system text in en/ar/ckb for all keys, offline send → failed → survives unmount → retry once, double tap, rate-limit wait, composer card warning, offer sheet incl. Arabic-Indic custom amounts, offer card buttons only for the receiver).
  - `npx tsc --noEmit` and `npx expo lint`: clean for my files.
  - `node scripts/web-check.mjs --port 4205 --out /tmp/wm-c`: `/inbox` and `/chat/th-ahmed` in en/ar light, en dark, `/inbox` ar, `/chat/th-trip-ahmed-1-am` ar and ckb: 0 console/page errors. A script typed a message (Enter), opened the offer sheet, sent 2,000 IQD per seat and waited 7 s: the demo driver answered "Deal…", the card turned Agreed and the system line "Price agreed" appeared. RTL mirrors correctly (bubbles, back chevron, send icon, sheet).
- Open issues / notes:
  - Native (keyboard behaviour on iOS/Android, haptics, long-press sheet) is typecheck-only here. The composer sits in `Screen`'s footer inside a `KeyboardAvoidingView`; check the gap above the keyboard on device.
  - No "I'm typing" signal is sent (the contract has no call for it); the indicator shows the other side's typing events.
  - Muting is stored locally only; `notifications.ts` (F2) could read `useThreadPrefsStore.getState().muted` to skip local notifications for muted chats.
  - Offline is detected through TanStack's `onlineManager` (web events; on phones it is always "online" until a NetInfo listener is wired): a failed send is shown as not sent either way. No automatic re-send on reconnect, the user taps retry (never double-sends).
  - Inverted `FlatList` on web works (checked); wheel scrolling feels normal in Chromium.
  - Price offers are only offered in direct chats (the backend rejects them in groups).

- 2026-12-14 · N · Drive tab, /search, route preview, /navigate and demo drive done (`src/features/navigation/`).
  - Pure engine in `engine/` (route path/projection, progress, off-route and arrival, instructions, maneuver icons, camera, haptic cues, alerts, simulator, navigate params, session store); 81 tests in the folder pass; tsc and lint clean for owned files.
  - Custom never-mirrored SVG maneuver set; turn banner with lanes and Then chip; bottom bar, speed bubble, recenter pill, reroute banner, arrival card, keep-awake, haptic cues.
  - Web-checked en/ar/ckb, light/dark: search, preview, choose-on-map, demo drive. Only console errors are expected Photon CORS ones (offline fallback shows curated places).
  - Task R integration points: `onReportPress` in `drive-screen.tsx`, `onReport` in `navigate-screen.tsx`, the `reportMarkers` arrays in both, and `components/nav-slots.tsx` (`AlertsAheadSlot`, `StillTherePromptSlot`, currently render null; `ahead`/`toConfirm` are computed in `navigate-screen.tsx`).
  - Known: Drive screen is mounted twice on web (hidden duplicate, shell issue); kit TextField shows the browser focus outline on web; native checks (haptics, keep-awake, Apple Maps camera padding, iOS tab-bar offset) not possible here.

## RR — rides, rider side (port 4203)
- Built (`src/features/rides/`):
  - `shared/` (for RD and C): `DriverCard`, `TripRow`, `SeatDots`, `VerifiedBadge`, `PriceNote` (inline and `card`), `CarLine` (`showPlate`: full plate when the backend sent it, else masked), `areaCircles(bases, colors, { idPrefix, emphasis })`, `AreasMap` (small circles-only map with area names), `personName`/`personFirstName` (altNames in the reader's script), `vehicleName`/`colorName`. All exported from `shared/index.ts`.
  - `rider/`: `rides-screen` (Rider | Driver segment only when `me.hasDriverProfile`, `driverMode` persisted; upcoming-rides strip; "Become a driver" card; near Current location | Home; Filters sheet applied live; List | Map), `filters.ts` (+test), `filters-sheet`, `drivers-map` (circles only; tap inside a circle or a chip selects; selected = strong circle + card), `driver-profile-screen`, `trip-details-screen`, `book-screen` (+ `pickup-map`; success view with Open chat), `booking-status-screen` (+ `timeline.ts`, `status-timeline`, `live-trip-map`, `rate-sheet`, `share-trip.ts`), tests for each pure piece.
  - Routes replaced: `(tabs)/rides.tsx`, `drivers/[id].tsx`, `trips/[id].tsx`, `book/[tripId].tsx`, `bookings/[id].tsx`. `rides.json` in en/ar/ckb (no top-level `driver` key: that subtree is RD's; I added `driverStub.*` for the stub, RD may delete it).
- Verified:
  - `npx jest src/features/rides`: 5 suites, 28 tests (default filters at 22:30 UTC = Dec 7, `toNearbyQuery`, `timelineStep` for every status/phase, `shareTripText` plate only when confirmed and no phone, bookability, price never on a driver card, masked/full plate, area circles). `src/i18n/locales.test.ts` passes. `npx tsc --noEmit` and `npx expo lint` clean for my files.
  - web-check (port 4203): `/rides`, `/drivers/drv-ahmed`, `/trips/trip-ahmed-1-am`, `/bookings/bk-me-ahmed`, `/bookings/bk-me-mustafa`, `/book/trip-karwan-1-am` in en/ar light, en dark, ckb on three. Scripts (`/tmp/wm-rr/*.mjs`): book end to end (list → Karwan → profile → Book → send twice → success → status, plate hidden; the demo driver declined within seconds and the status updated live), cancel with a reason, simulate trip day (live map, ETA, "I'm outside"), list/map toggle in en and ar. 0 page errors; the only console errors are Photon CORS in the sandbox (falls back to the curated place).
- Open issues:
  - **F3 web bug, not fixed (edit to F3's file was blocked):** `src/components/map/app-map.web.tsx`, the attribution-control effect cleanup calls `runtime.map.removeControl(control)` after the earlier effect already did `map.remove()`, which throws `Cannot read properties of undefined (reading 'off')` on every unmount of a loaded map and blanked the whole app in my booking flow. Fix: wrap that `removeControl` in try/catch (or skip when the map is gone). I verified my flows on a build whose maplibre bundle was patched the same way (`/tmp/wm-rr/patch-dist.sh`, dist only). Until it is fixed, leaving any screen with a map on web (booking success, rides List/Map toggle, back from booking status) is broken.
  - Seed oddity (F2): `trip-karwan-1-am` and some trips show the same area as from and to ("Bab Al-Sharqi → Bab Al-Sharqi").
  - Native is typecheck-only: Share sheet, haptics, the pickup map tap-to-move, live map camera fit.
  - Reminders (20:00 the evening before, 30 min before) come from F2; nothing is scheduled by the screens.
- Notes for RD and C:
  - `DriverHome` (`rides/driver/driver-home.tsx`) is rendered under the Rides header and segment inside a flex:1 View with no padding: own your ScrollView/FlatList and the 20 pt side padding. Replace the stub; keep the export name.
  - Reuse `TripRow`, `SeatDots`, `CarLine`, `AreasMap`, `areaCircles`, `personName` from `@/features/rides/shared`. Car colour names are `rides:colors.*`.
  - Chat: the booking status opens `/chat/<booking.threadId>`; "I'm outside" sends a plain text message with `useSendMessage`.
  - Screenshot ids: drivers `drv-ahmed`, `drv-karwan`, `drv-mustafa`; trips `trip-ahmed-1-am` (my confirmed), `trip-mustafa-1-pm` (my requested), `trip-karwan-1-am` (free); bookings `bk-me-ahmed`, `bk-me-mustafa`.

## Task R: Road reports and community (2026-12-14)
- Built `src/features/reports/**`: `ReportSheet` (tiles -> optional subtype chips -> note only when stopped -> Send; 2 taps), `ReportTile`, custom SVG `ReportGlyph` per type, `ReportPin` (teardrop in report colour, fades by `reportOpacity`, saffron ring on mine), `useReportMarkers`, `ReportDetailSheet` (title, age and distance, road, reporter and level via `levelForPoints`, counts, Still there / Not there, Thanks, Remove with confirm for mine), `AlertsAheadBanner`, `StillTherePrompt` (8 s auto-dismiss, asked once per report), `useSendReport` (toast "Report sent / Undo" for 4 s, rate-limit toast), `report-format.ts`. i18n en/ar/ckb `reports.json` filled.
- Integration: Drive (pins, Report button, detail sheet; reports are now fetched whenever the reports layer is on) and Navigate (pins with 56 pt touch, Report button, alerts banner, still-there prompt). `components/nav-slots.tsx` removed.
- ENABLED_REPORT_TYPES is the only source of types: sheet tiles, pins, alerts, prompt and route counts all go through `filterEnabledReports` / `enabledReportTypes`.
- Verified: `npx jest src/features src/i18n` 248 pass; tsc and lint clean; web-check on port 4202: send flow (en light, ar light screenshots of the sheet, en light toast), detail sheet (en light, ckb dark), demo navigate (en light).
- Notes: sheet closes before sending so the toast is not hidden behind it (kit toasts sit under web sheets). `useReportMarkers` uses N's `useNow`. Detail/Drive screens now need `ToastProvider` and `DialogProvider` (drive-screen test updated).
- Open: native haptics/Apple Maps pin redraw not testable here; the alerts banner and still-there prompt are covered by component tests, not seen in a screenshot (no report fell on the demo route in the run); the traffic glyph (two cars) is small and blobby at pin size.

## Task P — onboarding, profile, settings, safety (2026-12-14)
Built: 6 onboarding screens + memory-only onboarding store (phone format, 6-box code input with paste/Arabic digits/shake/lockout, resend countdown, SMS fallback, demo-code Fill), Profile tab, all settings screens (persist to settings store), Safety centre (SOS by region from emergency config, trusted contacts max 5, share trip, tips), report-user, About (version, OSM attribution, licences, demo reset).
Verified: jest for onboarding/settings/safety (tests incl. settings persistence and tel: link), tsc and lint clean for owned files, web-check en/ar (ckb on onboarding) light, onboarding walked end to end.
Open: dark/ckb shots not exhaustive on every screen; native is typecheck-only; SUPPORT_EMAIL is a placeholder.

## RD — rides, driver side (port 4204)
- Built (`src/features/rides/driver/`):
  - `driver-home.tsx` (replaces RR's stub, same export): verification banner (pending/rejected) or "Verified driver", Post a trip, the two quick templates, trips grouped by day (`TripRow`, seat dots) with each trip's waiting requests inline (`request-row.tsx`: optimistic Accept/Decline, Accept disabled when the trip is full or the rider wants more seats than are left), skeleton / empty / error states and a calm "offline, showing saved trips" banner.
  - `setup/`: 4-step wizard (`setup-screen`, `step-car` with Iraqi taxi model chips, 11 colour swatches, year, province sheet + plate digits, seats 1-6, AC; `step-bases` with a pin map, the live fuzzed-circle preview (500 m grid, 600 m radius) and the privacy explanation; `step-documents` via expo-image-picker (camera + gallery on phones, file input on web, permission-denied banner); `step-review` with Edit links; done view "Checking" then a restrained "Verified" polled every 2 s). Pure logic in `setup-state.ts` (`normalizePlate`, `advance` moves only when the step is valid, `toProfileInput`) and `car-data.ts`. A rejected driver reopens at the documents step with the profile prefilled.
  - `post-trip-screen.tsx` + `post-trip-form.ts`: date chips (today to +7), 15-minute times (quick chips + "More times"), flex 0/10/15/30, From Home/Work/My location (grid-snapped)/Another place, To likewise, `place-picker-sheet.tsx` (search with offline hint, or pick on the map), seats, Saturday-first weekday repeat, note, live preview with `TripRow`, templates via `?template=morning|evening`. Posting opens the manage screen.
  - `manage-trip-screen.tsx` + `pickup-order.ts` + `rate-riders-sheet.tsx`: requests, riders in pickup order (nearest-first, up/down buttons, reset), chat per rider and group chat, Start -> `startTrip` then `/navigate` with `buildNavigateParams` (destination = trip end, waypoints = remaining pickups in order, `tripId`), Mark picked up, Complete (confirm when riders are not picked up) then Rate riders, Cancel with reason (prompt with choices).
  - Routes replaced: `app/driver/setup.tsx`, `driver/post-trip.tsx`, `driver/trips/[id].tsx`. `rides.json` en/ar/ckb: new `driver.*` subtree; `driverStub.*` removed.
- Verified:
  - `npx jest src/features/rides src/i18n`: 12 suites, 143 tests. Mine: `pickup-order` (`['A','C','B']`, move, reconcile), `setup-state` (plate `'بغداد 12345'` from `'١٢٣٤٥'`, forward only when valid, errors, profile input), `post-trip-form` (8 days ahead rejected, seats over the car, past time today, `departureOptions` 07:07 -> 07:15, Baghdad date at 22:00 UTC, templates), `request-row` (accept/decline, disabled when full or too many seats). `tsc --noEmit` and `expo lint` clean for my files.
  - web-check port 4204 (`--params driver=1`): `/rides`, `/driver/post-trip`, `/driver/trips/trip-me-1-am` in en and ar light, en dark, ckb light on two; `/driver/setup` as a new user. Scripts in `/tmp/wm-rd` (`setup-flow.mjs`: wizard with Arabic-Indic plate digits, file chooser documents, pending then verified; `driver-flow.mjs`: accept a request, post from the morning template two days ahead, start -> `/navigate?to=…&via=…&viaNames=Bilal|Hawre&tripId=trip-me-1-am`, mark picked up, complete, rate sheet): all PASS. RTL mirrors correctly (progress fill, steppers, arrows, position badge). Only console errors: Photon CORS in the sandbox.
  - The dist was patched with RR's `patch-dist.sh` for the F3 web map unmount bug (still open in `app-map.web.tsx`, see RR).
- Open issues:
  - F3 map unmount bug (see RR) still breaks leaving a screen with a loaded web map; it affects the setup Areas step and the place picker.
  - Native is typecheck-only: camera permission flow, `expo-image-picker` on devices, haptics, map tap-to-move pins.
  - The demo keeps no document images; the backend only checks the three required kinds are present (the national id is optional).
  - Starting a trip is allowed one day early by the demo backend; the real backend must keep "on the day".
- Notes for later tasks: `RequestRow` and `groupByDate` are reusable; the preview name under the home pin ("Riders will see: …") is the reverse-geocoded name, the backend may publish a different neighbourhood label.

## V3 fix pass (nav)
- Drive bottom row: NearbyChip now shrinks (flexShrink/minWidth, ellipsis), ReportButton never shrinks, row gap added; shorter ar/ckb nearby strings. Report button no longer clipped in ar/ckb.
- Route preview "via" names are split, FSI/PDI-isolated and joined with the locale separator (", " / "،").
- Demo drive speed 50 -> 120 km/h; nav End button is now the filled danger variant.

## V3 fix pass (shared)
- Text now sets writingDirection from the app direction (fixes Latin-first strings in ar/ckb, e.g. "Axiaway ..." with the full stop on the wrong side).
- Phones: expo-network feeds TanStack's onlineManager (`services/online.ts`), `refetchOnReconnect: 'always'`; the query cache is persisted (24 h, allow-list of non-sensitive scopes, `services/query-persist.ts`) so a cold start offline still shows data.
- One session subscription in `query-client.ts` clears the cache and its saved copy whenever the session leaves signedIn (sign-out, deletion, expired session).
- Root `ErrorBoundary` (`components/navigation/route-error.tsx`): themed retry screen, logged through the redacting logger.
- IS_DEMO is off unless `__DEV__` or `EXPO_PUBLIC_BACKEND=demo`; app.config.ts throws for an EAS production profile without `live`/`demo`; web-check builds with `demo`.
- Web text-field: no inner focus ring/background; toast default offset raised above the Report button; relativeTime treats under 2 min ahead as "just now"; phone numbers use Latin digits in all languages.
- Tests: `src/services/online-persist.test.ts`, extended `format.test.ts`.

## V3 fix pass (rides)
- Driver profile footer is stacked (Book a seat full width, Message below) so Kurdish/Arabic labels never truncate (`FooterActions stacked`).
- Booking status: SOS shows only once confirmed; a requested booking has Chat as the single footer action and a Cancel link under the headline. Driver names no longer break at a hyphen in the headline (U+2011).
- Reply-time stat uses "about N min" wording in ar/ckb (no bidi-neutral tilde). Kurdish driver badge is now "سەلمێنراو" (verified) so it differs from "پشتڕاستکرایەوە" (confirmed).
- New rides-local `StatusPill` (13px) replaces the 11px shared Badge for status labels on driver home, manage-trip and setup done.
- Driver request rows show rider rating and distance from the nearest base (rounded up to 100 m, from the approximate pickup); the note preview already existed. Tests added in request-row.test.tsx.

## V3 fix pass (social)
- i18n: ckb ambulance label and SOS title, ar offer "per" label, ar inbox title, brand written as Latin "Axiaway" in ar/ckb chat strings, ckb "Preferences", ar "Both", ckb language name "کوردی (سۆرانی)", ckb welcome wording.
- Profile "Member since" now shows month and year (no weekday).
- /report-user shows who is reported (avatar and name) and clears the sticky footer; the id param is validated with the new `idParam` helper (`src/utils/id-param.ts`), also used by /chat/[threadId] (not-found state on a bad id).
- Delete account and sign out now clear the saved last-known location (`clearLastKnown` added to location-store); test added.
- Safety centre "Report a problem" banner has a "Write to us" action; offer card title wraps to two lines; en "No contacts yet".
- Not done: fades under sticky headers/footers, Settings privacy value wording (visual nits).

## Final polish pass
- Rides post-trip: the day-chip row has a reading-end edge fade (expo-linear-gradient, flips in RTL) plus end padding so the last chip clears it.
- Safety: "Checked" footnote is month and year only (new `f.monthYear`, `time.monthYear` in all locales); emergency numbers use Latin digits, isolated LTR.
- Chat money and onboarding verify phone were already going through `f.currency` / `f.phone`; confirmed in ar screenshots (no code change needed).
- Rides routes (bookings, book, trips, drivers, driver/trips) validate ids with `idParam`; a bad id shows the standard not-found state (`rides/shared/invalid-id-screen.tsx`).
- ckb: rides driver badge/label now use the glossary "verified" (پشتڕاستکراوە / پشتڕاستکراو), matching common.json.
- Type scale `micro` is now 12/16 (SPEC §6 minimum; SPEC §6 line updated), Badge pill grown to 22 px; checked chat inbox, tab badge, driver profile.
- `eas.json` added (development / preview apk + demo / production live + autoIncrement), `cli.appVersionSource: "remote"` because app.config.ts sets only `version`, not build numbers. `expo-dev-client` is not installed yet: add it before the first development build. No eas command was run.
- Verified: tsc 0, jest 95 suites / 859 tests, lint clean, web-check in /tmp/wm-final (post-trip ar/ckb, safety en/ar, chat offer ar, verify ar, driver profile ckb).

## Private web preview (claude.ai page)
- Built the demo web app (`EXPO_PUBLIC_BACKEND=demo`) and published it privately to the founder as a claude.ai page (titled "Waymate app preview", the name at that time). The page cannot reach outside servers, so everything it needs is shipped with it: OpenFreeMap styles, sprites, glyphs and vector tiles (all Iraq to zoom 8, Baghdad streets to zoom 14, Erbil to 12), plus street routes from central Baghdad to the 32 curated Baghdad places (precomputed with OSRM). Other routes fall back to the app's own straight-line estimate; search falls back to the curated places.
- App change: `web-style.ts` / `app-map.web.tsx` accept a style URL relative to the page and resolve its glyph, sprite and tile URLs against the style (new `baseUrl` option, `resolveStyleUrl`); tests added in `web-style.test.ts`. Production (absolute OpenFreeMap URLs) is unchanged.
- The page-only adjustments live in `scripts/web-preview/postprocess.mjs` (relative paths, plain chunk names, base64 map data because the host serves no .pbf files, a loading spinner, the saved-routes answerer). The app source is not touched by them.
- Verified: map suites 81/81, tsc clean, eslint clean on the changed files; local run under the page's content rules (onboarding, Drive map, search Mansour Mall, real-road route 8.7 km, demo drive, Inbox chat, trip details, driver profile, Arabic map labels); in the page viewer the app starts with no errors (light and dark). The viewer check has no WebGL, so the map itself was checked only locally.
- Open: location is blocked inside the page, so the preview always starts in central Baghdad; places outside the shipped area show only main roads.

## Backend: database and API server (2026-12-14 to 15)
- Built `backend/` (see backend/README.md): Postgres 16 + PostGIS schema in migrations 0001-0012 (no table reachable by anyone but the server), a Node 22 API with one RPC route per contract method, its own sign-in sessions, login codes (the sender is still `log`: a WhatsApp/SMS provider must be added), rate limits, privacy views, rides, bookings, chat and live trips, live updates by polling (commit-ordered `<xid>:<id>` cursor), profile photos re-created and served by the server (`GET /v1/avatars/<id>`, metadata removed, at most 2048 px), driver documents through `POST /v1/upload`, and a clean-up route (`POST /v1/cron/cleanup`: closes stale trips, deletes old data).
- App: live adapter `src/services/live/` (switched on by `EXPO_PUBLIC_BACKEND=live` + `EXPO_PUBLIC_API_URL`), position sharing, privacy sync, phone-side photo resizing, the shared start window `src/utils/trip-window.ts` (manage-trip screen shows when the trip can be started; texts in en/ar/ckb), ghost drivers keep sending their position during their own started trip, strict timestamps, `LIMITS.uploadTimeoutMs`. Contract changes are listed in DECISIONS ("Backend").
- Review and fixes: an independent review found privacy, integrity and hardening problems; all were fixed in two rounds of two parallel fixers. A second review found 3 medium and 8 low problems (a deadlock between requests of one person, report mutes left after account deletion, flaky tests, block/booking races, photo metadata after the image data, no picture size limit, uploads cut at 30 s, a stuck realtime cursor, sign-in code sending inside the request); all were fixed in a third round. The third round's own review stopped at a usage limit, so the lead checked its riskiest parts (the per-user advisory lock and its re-check, background code sending) by reading the code.
- Verified: backend `npx vitest run` 18 files / 396 tests, three runs in a row; backend tsc and eslint clean; app tsc clean, `npx expo lint` clean, jest 102 suites / 924 tests; web-check of /driver/trips/[id] in en/ar/ckb (start hint).
- Docs: backend/README.md, backend/src/views/README.md, "As built" notes in BACKEND_PLAN.md, DECISIONS.md ("Backend"), COSTS.md (server rows, finishing estimate).
- Open: nothing is online yet (needs the founder's accounts: database, server host, domain with HTTPS, WhatsApp/SMS provider, private storage for driver documents, a scheduler for the clean-up). Not built: push notifications, the admin panel, the route and search servers. The demo backend still gives trip riders their real ids (the server uses `rider:<bookingId>`).

## Rename to Axiaway and handover (2026-12-27)
- The app, server, tests, scripts, documents, store ID, saved-data keys, headers and settings all use the new name; the choices are in DECISIONS ("Rename to Axiaway"). All 99 texts with the name were read again in English, Arabic and Kurdish; wordings for a native speaker to confirm are at the end of TRANSLATIONS.md.
- New app icon, splash and favicon (`scripts/make-icons.mjs`).
- `docs/HANDOFF.md`: everything needed to continue the project somewhere else. Its set-up steps were tried on a clean copy.
- Fixed on the way: Arabic counts on real phones (`src/i18n/plural-rules.ts`); the map's credit line was half covered by the "users nearby" pill and the Report button; red error boxes in development on web (the phone-only style `direction`, phone-only props on a web `<svg>`, buttons inside a button on the driver cards); the country code on the sign-in screen read "964+" in Arabic and Kurdish; on iPhones the tab bar covered the Google or Apple logo of the Drive map.
- Two reviewers who had not taken part checked the rename, the documents and the code changes. They found no serious fault; their nine points are fixed (or already were), plus one saved-data key they had missed.
- `.gitignore` now also covers `.env` and `backend/.data/` (uploaded driver documents). The unused starter icon `assets/expo.icon/` is gone.
- Verified: app tsc and lint clean, jest 103 suites / 933 tests; server tsc and lint clean, vitest 18 files / 396 tests; 17 screens opened in development mode on web (English, Arabic, Kurdish, light and dark) with no error box; web demo and 37 screenshots rebuilt with the new name.
- Open:
  - The published demo page still shows the old name and is open to anyone with the link; only the founder can change its sharing.
  - Not tried on real phones: the plural rules are tested with `Intl.PluralRules` removed, not on a device.
  - The `production` profile in `eas.json` has no `EXPO_PUBLIC_API_URL` yet (there is no server address).
  - Map credit: the route card (route preview) and the bottom bar (turn-by-turn) still cover the map's credit line on web. On phones, check that they do not cover the Google or Apple logo, which the map terms ask to keep visible; a bottom `mapPadding` moves it, as on the Drive tab (also not seen on a device yet).
  - "Axiaway" needs a trademark check: Axway is an existing software company with a similar name.
