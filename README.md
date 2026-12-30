# Axiaway

A silent (no voice) navigation app for Iraq, in the style of Waze, with road reports from the community. Taxi drivers and riders also find each other in the app to book a ride for the next day. The price is agreed in chat and the app never handles money.

Languages: English, Arabic and Kurdish Sorani (right-to-left layouts included).

**New to this project, or opening it on another computer? Start with `docs/HANDOFF.md`.** (Until 27 December 2026 the app was called Waymate.)

## In plain words (for the founder)

- You open the map, search a place and get a route. The app guides you with a visual banner and an optional vibration before turns. It never speaks.
- Anyone can report traffic, police, accidents, hazards, checkpoints and closures in two taps. Other drivers confirm or deny them, and reports expire by themselves.
- A licensed taxi driver posts the trips they will drive tomorrow (for example "07:30 from Karrada to Mansour, 4 seats"). A rider books a seat, the driver accepts, and they agree the price in chat.
- Privacy is built in: riders see only the neighbourhood of a driver's base, never the exact address. The full plate and the exact pickup point are shared only after a booking is confirmed. Phone numbers are never shown.
- Everything you see today runs on a built-in **demo backend** with made-up Iraqi data. The real server and database are written and tested (`backend/`), but they are not online yet.

## Main features

- Map, place search (Iraq only), route preview with alternatives, turn-by-turn guidance, arrival.
- Road reports (6 types) with votes, thanks, expiry and a reputation level for reporters; traffic layer; nearby users on the map (approximate, rotating ids, ghost mode).
- Rides, rider side: drivers near you, filters (day, time, seats, verified only), driver profile and trips, booking request, booking status with live trip day, reminders, ratings.
- Rides, driver side: 4-step setup (car, bases, documents, review), post trips (repeat on weekdays), accept or decline requests, pickup order, start trip with navigation through the pickups, complete and rate riders.
- Chat: direct and trip group chats, quick replies, price offer cards, share location, block and report.
- Profile, settings (language, theme, digits, map options, privacy, notifications), safety centre (SOS numbers, trusted contacts, share trip), account deletion.

## Stack

Expo SDK 58, React Native 0.88, React 19.3 (React Compiler on), TypeScript 6, Expo Router, TanStack Query, zustand, zod, i18next. Maps: `react-native-maps` on phones, MapLibre GL on the web. Details in `docs/ARCHITECTURE.md`.

## Run it

Needs Node.js and npm.

```bash
npm install          # also copies the MapLibre worker into public/ (postinstall)
npx expo start       # then press w (web), i (iOS simulator), a (Android emulator), or scan the QR code
```

Shortcuts: `npm run web`, `npm run ios`, `npm run android` (each starts the dev server and opens that platform).

| Platform | Notes |
|---|---|
| Web | Quickest way to look at the app. Uses MapLibre with OpenFreeMap tiles. No haptics, no notifications, a file picker replaces the camera. |
| iOS | `npm run ios` needs a Mac with Xcode for the simulator. Without a Mac, install a build from EAS (below) on a real iPhone. Apple Maps is used unless a Google Maps iOS key is set. |
| Android | `npm run android` needs Android Studio and an emulator, or a real phone. Maps use Google Maps and need a key to render tiles. |

### Native maps and development builds

Maps, notifications and the other native modules are configured through config plugins in `app.config.ts`. **Expo Go may not include every native module or setting this app needs.** In particular, Google Maps on Android and iOS needs your own API keys, and remote push notifications are not available in Expo Go. For real native testing make a development build. `expo-dev-client` is installed, so the `development` EAS profile below produces a dev-client build.

```bash
npx expo run:android     # or run:ios (Mac only): builds locally and installs on a device or emulator
# or in the cloud, without Xcode or Android Studio:
npx eas-cli@latest build --profile development --platform android
```

Google Maps keys are read from environment variables when the app is built (never commit real values; put them in `.env.local` or EAS secrets):

- `GOOGLE_MAPS_ANDROID_KEY`: Maps SDK for Android, restricted to the app package and signing SHA-1.
- `GOOGLE_MAPS_IOS_KEY`: Maps SDK for iOS, restricted to the bundle id. Without it iOS uses Apple Maps.

## Demo mode

Demo mode runs the in-memory backend in `src/services/mock` (seeded with drivers, trips, reports, chats and simulated activity around the user, or around Baghdad). It is on in development, and in any build made with `EXPO_PUBLIC_BACKEND=demo`.

Web only, add these to the URL (for example `http://localhost:8081/?wm_demo=1&lang=ar&theme=dark`). They are used by the screenshot script and are never active on phones or in live builds:

| Parameter | Effect |
|---|---|
| `wm_demo=1` | Signs in the seeded demo user ("Noor Hassan") with onboarding finished. |
| `driver=1` | With `wm_demo=1`: the demo user is a verified driver in driver mode, with trips tomorrow and rider requests. |
| `wm_fresh=1` | Wipes local state and demo data: first launch, starting at the language screen. |
| `lang=en\|ar\|ckb` | UI language. |
| `theme=light\|dark` | Appearance. |

Inside the app: Settings, About has "Reset demo data", and a booking can "Simulate trip day". Dev-only pages: `/dev/kit` (UI kit gallery) and `/dev/map` (map lab).

## Scripts

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Jest (jest-expo); tests sit next to the code as `*.test.ts(x)` |
| `npm run lint` | `expo lint` |
| `node scripts/web-check.mjs` | Builds the web app, serves it, opens routes in headless Chromium with the demo params and saves screenshots plus a console-error report. Example: `node scripts/web-check.mjs --port 4101 --out /tmp/wm --routes "/,/rides" --lang en,ar --theme light,dark`. Needs Playwright with Chromium installed (it is not in `package.json`; the script requires it). Header of the script lists every option. `npm run web-check` is the same. |
| `npm run export:web` | `expo export --platform web` |
| `node scripts/make-icons.mjs` | Regenerates the app icons from the design tokens. Needs Playwright too. |
| `scripts/web-preview/` | Tools that turn the demo web build into a folder that runs from any web address, with its own map data. See `scripts/web-preview/README.md`. |

Before finishing a change: typecheck, test, lint, and a web-check of the screens you touched.

## Backend switch

`EXPO_PUBLIC_BACKEND` chooses the backend at build time:

| Value | Result |
|---|---|
| `demo` | Demo backend and the web demo params. |
| unset, in development (`__DEV__`) | Demo, so `npx expo start` just works. |
| `live` | The real server in `backend/`, at the address in `EXPO_PUBLIC_API_URL`. In release builds, demo mode and the `/dev` pages are off. |
| unset or mistyped in a release build | Demo mode off. |

`app.config.ts` stops a build with `EAS_BUILD_PROFILE=production` unless `EXPO_PUBLIC_BACKEND` is `live` or `demo`, so demo data cannot reach a release by accident. The screens only use the interfaces in `src/services/contracts.ts`, so the real backend replaces the demo one without screen changes. How to run the server on your own computer: `backend/README.md`.

## EAS build profiles

`eas.json` defines three profiles:

| Profile | For | Settings |
|---|---|---|
| `development` | Development build with the dev client, for real-device work | demo backend, unless `EXPO_PUBLIC_BACKEND=live` is set |
| `preview` | Internal testing: Android `.apk`, installable without the store | `EXPO_PUBLIC_BACKEND=demo` |
| `production` | Store builds | `EXPO_PUBLIC_BACKEND=live` |

```bash
npx eas-cli@latest build --profile preview --platform android
```

The build number comes from EAS (`cli.appVersionSource: remote`) and goes up by itself with every production build. The version people see is `version` in `app.config.ts`: change it there and in `APP_VERSION` (`src/config/app.ts`).

## Folder structure

```
src/
  app/            routes only (Expo Router); each file renders a screen from src/features
  components/     ui/ (UI kit), map/ (AppMap: native and web), navigation/, illustrations/
  features/       navigation, reports, rides (rider, driver, shared), chat, onboarding, profile, settings, safety
  services/       contracts.ts and types.ts (the contract with the server)
                  mock/ (demo backend), live/ (talks to the real server), osm/ (OSRM routing, Photon search),
                  queries/ (TanStack hooks), rules/ (report expiry, reputation: shared with the server),
                  location/, notifications.ts, bootstrap.ts
  stores/         settings, session, location (zustand)
  i18n/           locales/{en,ar,ckb}/*.json, formatting of numbers and dates
  theme/          design tokens and ThemeProvider
  utils/          geo, privacy (grid snapping, masking), validation (zod), rate limiter, logger
  config/         app.ts (constants, ENABLED_REPORT_TYPES), emergency.ts
  providers/      app providers
assets/           icons, splash
public/           MapLibre worker (copied on npm install)
scripts/          web-check.mjs, copy-maplibre-worker.mjs, make-icons.mjs, web-preview/ (builds the shareable web demo)
backend/          the real server and database: PostgreSQL migrations, API server, tests (own README and package.json)
docs/             see below
```

## Documentation

| File | Content |
|---|---|
| `docs/HANDOFF.md` | **Read this first.** What the app is, what is done, what is left, how to set it up somewhere else and how to continue. |
| `docs/SPEC.md` | What the app does: product rules, screens, design, privacy requirements, demo mode. |
| `docs/ARCHITECTURE.md` | How it is built: stack, folders, contracts, conventions, how to verify. |
| `docs/COSTS.md` | Launch and running costs by size, recommended low-cost setup, legal questions for a local lawyer. |
| `backend/README.md` | The server as built: how to run it, its settings, how it talks to the app, how to put it online. |
| `docs/BACKEND_PLAN.md` | The plan the server was built from: stack, data model, endpoints, privacy views, realtime, auth, milestones, founder checklist. |
| `docs/DECISIONS.md` | Dated log of judgement calls. |
| `docs/PROGRESS.md` | Build log and open issues, per area. |
| `docs/TRANSLATIONS.md` | Translation glossary (all translations are drafts for native review). |
| `docs/superpowers/plans/` | The implementation plans of the app and the server. |
| `CLAUDE.md`, `AGENTS.md` | Rules for AI coding agents working in this repo. |

## Status

- **Done:** every screen, in three languages, against the demo backend; the server and database (`backend/`) and the part of the app that talks to them; typecheck, tests and lint are clean; the web build is checked with screenshots.
- **Needs a check on real devices** (so far only typechecked or tested on the web): haptics, keep-awake, native maps (Google Maps and Apple Maps, overlays, camera), keyboard handling in chat and forms, push and local notifications, camera and photo picker, location permission flows, RTL reload on Android and iOS.
- **Open items:** the Arabic and Kurdish texts are drafts for native review; `SUPPORT_EMAIL` is a placeholder; Terms and Privacy links need real pages.
- **Not built:** sending login codes by WhatsApp or SMS, push notifications, the admin panel, our own route and search servers, CarPlay and Android Auto.
- **Next:** put the server online (`backend/README.md`, "Going live"), set up Apple and Google accounts, run the cost-doc legal questions with a local lawyer, then a closed pilot in one or two cities. The full list is in `docs/HANDOFF.md`.

## License

`LICENSE` came with the Expo starter template this project was created from. No licence has been chosen for Axiaway's own code yet, so ask the founder before you share it publicly.
