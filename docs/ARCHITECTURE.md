# Axiaway — architecture & conventions

Read `docs/SPEC.md` first (what to build). This file says **how**. If they disagree, SPEC wins on behaviour, this file wins on structure; record any judgement call in `docs/DECISIONS.md` (append a dated line: who, what, why).

## 1. Stack (installed — do not change versions)

| Area | Choice |
|---|---|
| Framework | Expo SDK **58** (`expo@~58.1`), React Native **0.88**, React **19.3** with **React Compiler on**, TypeScript **6** strict, New Architecture |
| Routing | expo-router (file routes in `src/app/`, `NativeTabs` from `expo-router/native-tabs`, `Stack` from `expo-router/stack`; import navigation helpers from `expo-router`, **never** `@react-navigation/*`) |
| Native UI | `@expo/ui` (universal: Host, BottomSheet, Switch, Picker, Slider, List…; SwiftUI/Compose on device, react-dom on web) where it fits; custom RN components for branded UI |
| Animation | react-native-reanimated 4 + react-native-worklets, react-native-gesture-handler 3, expo-haptics |
| Maps | react-native-maps (native) / maplibre-gl (web) — only inside `src/components/map/` |
| Location | expo-location; keep awake: expo-keep-awake |
| Data | TanStack Query v5 (`src/services/queries`), zustand v5 (+ persist → AsyncStorage), zod v4 |
| i18n | i18next + react-i18next + expo-localization; date-fns v4 (`ar`, `ckb` locales exist) |
| Storage | expo-secure-store (token, trusted contacts), @react-native-async-storage/async-storage (settings, demo DB) |
| Geo math | @turf/{helpers,distance,bearing,destination,nearest-point-on-line,length,along,line-slice-along,bbox} |
| Other | expo-image, expo-image-picker, expo-notifications (local reminders), expo-crypto (ids), react-native-svg, @expo/vector-icons, expo-blur, expo-linear-gradient |
| Tests | jest-expo + @testing-library/react-native (colocated `*.test.ts(x)`) |

Docs: Expo's official skills are at https://github.com/expo/skills, in `plugins/expo/skills/` (clone them if you use an AI assistant; read `expo-router`, `expo-ui`, `expo-native-ui`, `expo-design-system`, `expo-animation`, `expo-data-fetching` SKILL.md + references when relevant). SDK-58 docs: `https://docs.expo.dev/versions/v58.0.0/<path>.md` (curl works). For any `@expo/ui` component, the installed `.d.ts` under `node_modules/@expo/ui/build/universal/` is the source of truth.
**Add a dependency only if essential**, with `npx expo install <pkg>` (one agent at a time touches package.json: note it in DECISIONS.md).

## 2. Folders, routes and ownership

```
src/
  app/                    routes only; each file renders a screen from src/features/** (thin, default export)
  components/ui/          UI kit (F1)              components/map/  AppMap (F3)       components/illustrations/ (F1)
  components/navigation/  tab bars (F1)
  features/
    navigation/  (N)   drive screen, search, route preview, /navigate, engine/ (pure TS), demo drive
    reports/     (R)   report sheet, pins, detail sheet, alerts ahead, still-there prompt, reputation helpers
    rides/shared (RR)  driver/trip cards, seat dots, area circle helpers   rides/rider (RR)   rides/driver (RD)
    chat/        (C)   inbox, chat screen, bubbles, composer, price offer
    onboarding/  (P)   profile/ (P)   settings/ (P)   safety/ (P)
  services/      (F2)  types.ts + contracts.ts (CONTRACTS), index.ts, query-client.ts, mock/ (demo), live/ (the real server in backend/), osm/, queries/, location/, rules/ (report expiry, reputation), notifications.ts, bootstrap.ts
  stores/        (F2)  settings-store.ts, session-store.ts, location-store.ts
  i18n/          (F1)  index.ts + i18next.d.ts (Task 0), locales/{en,ar,ckb}/<ns>.json, format.ts, use-app-language.ts, native/ (permission strings)
  theme/         (F1)  tokens.ts, index.tsx (ThemeProvider, useTheme)
  utils/         (F2)  geo.ts, privacy.ts, validation.ts, rate-limit.ts, logger.ts, id.ts; time.ts + digits.ts (Task 0, contracts); haptics.ts (F1)
  providers/     (F1)  app-providers.tsx
  config/              app.ts, emergency.ts (shared constants)
  app/dev/             dev-only pages: kit.tsx (F1 UI kit gallery), map.tsx (F3 map lab); render nothing unless IS_DEMO
public/                maplibre-gl-worker.mjs (copied from node_modules by `npm install` → scripts/copy-maplibre-worker.mjs)
scripts/               web-check.mjs (screenshots), copy-maplibre-worker.mjs, make-icons.mjs, web-preview/ (web demo tools)
backend/               the server, its database and its tests (see backend/README.md)
```
Agents: F1 = UI foundation, F2 = data layer, F3 = map, N = navigation, R = reports, RR = rides rider, RD = rides driver, C = chat, P = onboarding/profile/settings/safety. Only edit files you own; if you must touch another area, keep it minimal and note it in DECISIONS.md.

### Route table (F1 creates every file; owners replace the placeholder body)
| File | Path | Presentation | Owner |
|---|---|---|---|
| `_layout.tsx` | root Stack + guards | — | F1 |
| `+not-found.tsx` | redirect to `/` | — | F1 |
| `(onboarding)/_layout.tsx`, `language`, `welcome`, `phone`, `verify`, `profile-setup`, `permissions` | `/language` … | stack, no header | P (layout F1) |
| `(tabs)/_layout.tsx` | tabs | — | F1 |
| `(tabs)/index.tsx` | `/` Drive | tab | N |
| `(tabs)/rides.tsx` | `/rides` | tab | RR (renders `DriverHome` from RD) |
| `(tabs)/inbox.tsx` | `/inbox` | tab | C |
| `(tabs)/profile.tsx` | `/profile` | tab | P |
| `search.tsx` | `/search` | modal | N |
| `navigate.tsx` | `/navigate` | fullScreenModal, no gesture | N |
| `drivers/[id].tsx`, `trips/[id].tsx`, `bookings/[id].tsx` | | push | RR |
| `book/[tripId].tsx` | | modal | RR |
| `driver/setup.tsx`, `driver/post-trip.tsx` | | modal | RD |
| `driver/trips/[id].tsx` | | push | RD |
| `chat/[threadId].tsx` | | push | C |
| `settings/{index,language,appearance,guidance,privacy,notifications,places,blocked,account,about}.tsx` | | push | P |
| `safety/index.tsx`, `safety/contacts.tsx`, `report-user.tsx` | | push / push / formSheet | P |
Root guard: `Stack.Protected` — onboarding group when signed out or onboarding unfinished, everything else when signed in. Headers: `headerShown: false` everywhere; screens render the UI kit `ScreenHeader` (consistent across iOS/Android/web and RTL).

## 3. Contracts (already written — read them)
- `src/services/types.ts` — domain model. `src/services/contracts.ts` — service interfaces + `ServiceError`. `src/components/map/types.ts` — `<AppMap>` API.
- Additive changes only (new optional fields/members). Never rename/remove; if a contract is wrong, fix every caller in the same change and note it in DECISIONS.md.

## 4. Services (F2)
- `services` (from `@/services`) is the only entry point. Screens use the hooks in `@/services/queries` (preferred) or `services.x` for imperative calls.
- **Mock backend** `src/services/mock/`: an in-memory database (users, drivers, trips, bookings, threads, messages, reports, traffic, presence) persisted to AsyncStorage (debounced) so demo state survives reloads; latency 120–450 ms; validates inputs (zod) and enforces privacy rules and rate limits exactly as the real server would; emits `ServiceEvent`s through an event bus (`services.realtime.subscribe`). Simulation timers: presence drift (3 s), occasional new reports (~90 s), chat replies/booking decisions (2–6 s), live trip day. Timers pause when the app is backgrounded (AppState). Demo "now" uses real time; trips are generated relative to today in Asia/Baghdad.
- Canned demo replies and notification texts live in the `system` namespace (F2) and are resolved with `i18n.t` in the current language when the message/notification is created. System chat messages (`kind: 'system'`) store a `systemKey` from §10.2 that the chat UI translates at render time.
- **Live backend** `src/services/live/`: the same contracts over HTTP to the server in `backend/`, used when `EXPO_PUBLIC_BACKEND=live`. `transport.ts` (one `POST /v1/rpc/<service>.<method>` per call, safe retries), `session.ts` (the signed-in session, in SecureStore on phones), `realtime.ts` (polls for events while someone listens and the app is in the foreground), `native.ts` (device wiring). Routing and place search stay on the OSM clients.
- **OSM clients** `src/services/osm/`: `osrm-routing.ts` (OSRM `route/v1/driving` with `steps=true&geometries=geojson&overview=full&alternatives=true&annotations=false`, 8 s timeout, maps to `Route`; fallback synthetic route when offline, `source:'fallback'`), `photon-geocoding.ts` (`/api?q&lat&lon&limit&bbox=<Iraq>&lang` — `lang=en` for English else `default`; reverse via `/reverse`), `curated-places.ts` (~60 well-known Iraqi places across Baghdad, Erbil, Basra, Mosul, Sulaymaniyah, Duhok, Kirkuk, Najaf, Karbala with en/ar/ckb names and verified coordinates — used offline and as search boost). Respect usage policies: debounce, cache, identify with a generic User-Agent where the platform allows.
- **Location** `src/services/location/`: `useLocationTracking()` (permission + `watchPositionAsync` with BestForNavigation while navigating, Balanced otherwise) writes to `useLocationStore`; `useCurrentPosition()` returns the effective position (simulated > gps > default) — demo drive writes simulated positions via the store API.
- **Bootstrap** `src/services/bootstrap.ts`: `useAppBootstrap()` → `{ ready }` after settings hydration, session restore, demo seed. **Web + demo only:** query params `?wm_demo=1&lang=en|ar|ckb&theme=light|dark&driver=1` create a signed-in demo user with onboarding done (used by screenshot scripts; never enabled in native or live builds).
- Errors: throw `ServiceError(code)`; UI shows `t('errors:'+code)`.

### Query hooks (`src/services/queries/`, F2)
`query-keys.ts` (`qk.*`), `use-me.ts`, `use-reports.ts`, `use-presence.ts`, `use-rides.ts`, `use-chat.ts`, `use-places.ts` (debounced search, reverse), `use-routes.ts`, `use-unread-count.ts`, `realtime-sync.ts` (`useRealtimeSync()` patches the cache from events; mounted once in providers). Location-based keys round coordinates to ~200 m cells. Mutations that users feel (votes, sends, accept/decline) are **optimistic** with rollback.

### Stores (`src/stores/`, F2)
- `useSettingsStore` (persisted): `language: LanguageCode | null`, `theme: 'system'|'light'|'dark'`, `digits: 'auto'|'arab'|'latn'`, `map: { showTraffic, showReports, showNearby, vibrateBeforeTurns, keepScreenOn }`, `privacy: { visibility: 'visible'|'anonymous'|'ghost', shareDriverArea }`, `notifications: { rideReminders, chatMessages, reportConfirmations }`, `recentSearches: Place[]` (≤ 10), `hydrated`, plus setters.
- `useSessionStore`: `status: 'unknown'|'signedOut'|'signedIn'`, `userId?`, `onboarding: { language, welcome, profile, permissions }` (booleans, persisted), `driverMode: boolean` (persisted), actions.
- `useLocationStore`: `permission`, `gps?`, `simulated?`, `setSimulated(pos|null)`, selector `effectivePosition()` with `source: 'gps'|'simulated'|'default'`.

## 5. UI foundation (F1)
- `useTheme()` → `{ scheme, colors, spacing, radius, typography, shadows, motion, isRTL, fonts }`; tokens from SPEC §6. `ThemeProvider` also feeds expo-router's navigation theme.
- UI kit (`@/components/ui`, all themed, RTL-aware, accessible, web-safe): `Text`, `Button`, `IconButton`, `Icon` (flipInRTL option), `Card`, `Chip`, `SegmentedControl`, `Badge`, `Avatar`/`AvatarStack`, `Rating`, `ListItem`, `SectionHeader`, `Divider`, `TextField`, `SwitchRow`, `Stepper`, `Screen`, `ScreenHeader`, `Sheet` (bottom sheet), `FloatingPanel` (non-modal card over the map), `Toast` (`useToast()`), `Dialog` (`useConfirm()` — **never `Alert.alert`**, it does nothing on web), `Skeleton`, `EmptyState`, `ErrorState`, `ProgressBar`, `PressableScale`, `PlaceholderScreen`.
- `@/utils/haptics`: `haptic('light'|'medium'|'success'|'warning'|'error'|'selection')`, respects settings, no-op on web.
- Fonts loaded in the root layout (`useFonts`) before hiding the splash; `typography` picks Plus Jakarta Sans (en) or Vazirmatn (ar/ckb).

## 6. Maps (F3)
`import { AppMap, type AppMapHandle } from '@/components/map'`. Web loading (verified in Task 0): `const ml = await import('maplibre-gl'); ml.setWorkerUrl('/maplibre-gl-worker.mjs')` — the worker is served from `public/`; OpenFreeMap tiles load in the headless screenshot browser. Also exported: `UserPuck`, `MapPin` (round icon pin with colour + optional count/label), `zoomForRadius`, light/dark styles. Native: Google provider on Android, Google on iOS only when `Constants.expoConfig.extra.hasGoogleMapsIosKey`, else Apple Maps (zoom ↔ altitude conversion). Web: maplibre-gl with OpenFreeMap styles (`OSM_SERVICES` in `src/config/app.ts`) tuned at runtime to the palette, markers rendered with React portals into maplibre `Marker` elements, circles as GeoJSON polygons, polylines as line layers with casing, `attributionControl` compact. Markers must not re-create on every render (key by `id`, re-render content only when `version` changes).

## 7. i18n (F1 sets up; every owner writes its namespace)
- Namespaces = files `src/i18n/locales/<lang>/<ns>.json` for `common, errors, onboarding, drive, reports, rides, chat, profile, settings, safety, system` (all exist, starting as `{}`). Owner per namespace: common/errors F1 (F2 may append `errors` keys for new error codes), system F2, onboarding/profile/settings/safety P, drive N, reports R, rides RR+RD (driver keys under `rides:driver.*`, RD owns that subtree), chat C.
- Keys are typed from the **English** files (`src/i18n/i18next.d.ts`), so `t('rides:booking.send')` is checked by `tsc`. Every key must exist in en, ar and ckb — `src/i18n/locales.test.ts` enforces parity and non-empty values.
- Import the i18n instance as `import { i18n } from '@/i18n'` (never the global `i18next` default export).
- `useAppLanguage()` → `{ language, isRTL, setLanguage }`; RTL flip on native uses `I18nManager.forceRTL` + reload (expo-updates `reloadAsync`, `DevSettings.reload` in dev); web sets `<html dir lang>`.
- `@/i18n/format`: `useFormat()` → `{ number, distance, duration, clock, tripTime, dayLabel, relativeTime, currency, phone, plate, digits }` bound to the current language + digits setting (re-renders when either changes); `createFormat(language, digits)` for non-React code (notifications); `isolateLTR(text)`. Exact outputs: plan Task F1. Never format numbers by hand in components.
- Glossary (use consistently):

| English | Arabic | Kurdish (Sorani) |
|---|---|---|
| taxi | تكسي | تەکسی |
| driver | سائق | شۆفێر |
| rider / passenger | راكب | سەرنشین |
| seat | مقعد | کورسی |
| book (a seat) | احجز | حیجز بکە |
| tomorrow / today | غداً / اليوم | سبەینێ / ئەمڕۆ |
| trip | رحلة | گەشت |
| traffic jam | زحمة مرورية | قەرەباڵغی هاتوچۆ |
| police | شرطة | پۆلیس |
| accident | حادث | ڕووداو |
| hazard | خطر | مەترسی |
| checkpoint | سيطرة | بازگە |
| road closed | طريق مغلق | ڕێگا داخراوە |
| report (on the road) | بلاغ | ڕاپۆرت |
| chat / message | محادثة / رسالة | گفتوگۆ / نامە |
| price | السعر | نرخ |
| Iraqi dinar | دينار عراقي (د.ع) | دیناری عێراقی |
| home / work | البيت / العمل | ماڵ / کار |
| verified | موثّق | پشتڕاستکراوە |
| pickup point | نقطة الالتقاء | شوێنی سواربوون |
Arabic: Modern Standard, short, friendly; Iraqi words above where clearer. Kurdish: Kurdish letters only (ک ی ە ێ ۆ ڕ ڵ, never ك ي ه-as-vowel). Add new terms to `docs/TRANSLATIONS.md` (all translations are drafts for native review).

## 8. Conventions
- Files kebab-case; named exports (routes: default export only); `@/` imports; `StyleSheet.create` at the bottom; **no hex colours outside `src/theme`, map styles and illustrations**.
- Layout is RTL-aware: `start/end`, `marginStart/End`, `paddingStart/End`; no `left/right` except geographic map overlays. Flip directional chevrons; never flip map/turn arrows.
- All user-visible strings through `t()`; all numbers/dates through `@/i18n/format`.
- React Compiler rules: pure render, no prop/state mutation, refs only in effects/handlers. No reflexive `useMemo`/`useCallback`. If a library breaks under the compiler add `'use no memo'` with a comment.
- No `any`; no `Alert.alert`; no `console.log` (use `@/utils/logger`, which redacts phones/tokens/coordinates); no direct `fetch` outside `src/services/osm` and `src/services/live`.
- Web must work for every screen (preview build). Guard native-only APIs; give web fallbacks (file input instead of camera, no haptics, no notifications).
- Accessibility: roles + labels on icon-only controls, `accessibilityState`, ≥ 48 pt targets, contrast AA, `maxFontSizeMultiplier` ~1.3 on dense rows.
- Performance: FlatList for lists, stable keys, no work per location tick in big trees (isolate the puck/camera), images via expo-image.

## 9. Verify before you finish
1. `npx tsc --noEmit` → 0 errors. 2. `npx jest` (your tests + existing) → green. 3. `npx expo lint` → 0 errors.
4. Web check of your screens: `node scripts/web-check.mjs --port <yours> --out /tmp/wm-<you> --routes "/,/rides" --lang en,ar --theme light,dark` (builds once with `expo export` into `/tmp/wm-<you>/dist`, serves it, opens each route with `?wm_demo=1`, saves screenshots + console errors). Look at the PNGs (Read them) and fix what looks wrong. Ports: F1 4101, F2 4102, F3 4103, N 4201, R 4202, RR 4203, RD 4204, C 4205, P 4206, reviewers 43xx.
5. Append what you built + any open issues to `docs/PROGRESS.md` (newest at the bottom, keep it short).

## 10. Cross-feature contracts

### 10.1 Opening navigation from anywhere — `/navigate` params
`router.push({ pathname: '/navigate', params })` with string params:
`to` = `"<lat>,<lng>"` (required), `toName` (label), `via` = `"<lat>,<lng>;<lat>,<lng>"` (stops in order, optional), `viaNames` = names joined with `|` (optional), `tripId` (optional, driver trips: shows "Pickups" progress).
N implements `parseNavigateParams(params) → { destination, waypoints, tripId } | null` and `buildNavigateParams(input) → params` in `src/features/navigation/engine/navigate-params.ts`; RD uses `buildNavigateParams`. Without params, `/navigate` uses the route chosen in N's own preview (navigation store).

### 10.2 System chat messages (`ChatMessage.systemKey`, translated by C in the `chat` namespace)
`system.bookingRequested` {name, seats} · `system.bookingConfirmed` {name} · `system.bookingDeclined` {name} · `system.bookingCancelled` {name} · `system.riderJoined` {name} · `system.riderLeft` {name} · `system.tripStarted` · `system.tripCompleted` · `system.tripCancelled` {reason?} · `system.priceAgreed` {amount, per} · `system.pickedUp` {name}.
F2's mock creates them; C defines the keys `chat:system.*` in all 3 languages; `amount` is a number formatted by the UI.

### 10.3 Rules shared by the backend and the UI (`src/services/rules/`, F2)
`reports.ts`: `REPORT_LIFETIME_MIN` {traffic 30, police 60, accident 120, hazard 240, checkpoint 120, closure 1440}, `REPORT_SUBTYPES: Record<ReportType, ReportSubtype[]>`, `applyVote(report, vote, now)`, `shouldRemove(report)`.
`reputation.ts`: `REPUTATION_POINTS` {report 5, stillThere 1, thanks 1}, `LEVELS` [newcomer 0, scout 50, guide 200, navigator 600, legend 1500], `levelForPoints(points) → { level, min, nextMin, progress }`.

### 10.4 Privacy of rider pickups
Before a booking is confirmed, a driver receives `booking.pickup` with `location` snapped to the 500 m grid and `label` = area name; after confirming, the exact point and label. Riders receive `driver.vehicle.plate` only for confirmed bookings (masked `plateMasked` otherwise).

### 10.5 Dev pages
`/dev/kit` (F1) shows every UI-kit component in both themes and directions; `/dev/map` (F3) exercises AppMap (markers, polylines, circles, puck, camera). They render a redirect to `/` unless `IS_DEMO`.
