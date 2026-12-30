/**
 * App-wide constants. Rename the app here (and in app.config.ts) — nothing else hardcodes the name.
 */
import type { Bounds, LanguageCode, LatLng, ReportType } from '@/services/types';

export const APP_NAME = 'Axiaway';
/** Saved caches from another version are discarded; keep in step with app.config.ts. */
export const APP_VERSION = '0.1.0';

/**
 * Demo mode: in-memory backend with seeded data, the /dev pages and the web demo URL params. Safe by default:
 * it is on only in development or when EXPO_PUBLIC_BACKEND=demo is set on purpose (the founder's preview
 * build, scripts/web-check.mjs). A release build with the variable missing or mistyped runs without it.
 */
export const IS_DEMO = __DEV__ || process.env.EXPO_PUBLIC_BACKEND === 'demo';

/**
 * Which backend `services` talks to: EXPO_PUBLIC_BACKEND=live uses the Axiaway API server (`backend/`) at
 * EXPO_PUBLIC_API_URL; anything else the in-memory demo backend. Release builds for the stores set both.
 */
export const USE_LIVE_BACKEND = process.env.EXPO_PUBLIC_BACKEND === 'live';
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

/**
 * Live backend only: area data the server does not push (people nearby, road reports, traffic) is fetched
 * again this often while it is on screen. The demo backend pushes it as events instead (false = never).
 */
export const AREA_REFRESH_MS = {
  presence: USE_LIVE_BACKEND ? 20_000 : false,
  reports: USE_LIVE_BACKEND ? 30_000 : false,
  traffic: USE_LIVE_BACKEND ? 60_000 : false,
} as const;

export const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['ar', 'ckb', 'en'] as const;
export const RTL_LANGUAGES: readonly LanguageCode[] = ['ar', 'ckb'] as const;
/** Native names, shown in the language picker. */
export const LANGUAGE_NATIVE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  ar: 'العربية',
  ckb: 'کوردی',
};

/** Iraq bounding box (search results and demo data stay inside it). */
export const IRAQ_BOUNDS: Bounds = { north: 37.38, south: 29.06, east: 48.61, west: 38.79 };

/** Used when location permission is denied or unavailable (web preview): Tahrir Square, Baghdad. */
export const DEFAULT_CENTER: LatLng = { latitude: 33.3287, longitude: 44.4209 };
export const DEFAULT_ZOOM = 14;

export const TIME_ZONE = 'Asia/Baghdad';
export const DEFAULT_CURRENCY = 'IQD' as const;
export const COUNTRY_DIAL_CODE = '+964';

/** Privacy: public locations are snapped to grid cells of this size (metres). */
export const PRIVACY_GRID_M = {
  driverBase: 500,
  nearbyUser: 300,
} as const;

/**
 * Road report types the app offers and shows, in tile order. Police and checkpoint reports are legally
 * sensitive in Iraq (docs/COSTS.md §7, "Questions for a local lawyer" 6): if the lawyer advises it, delete
 * them here — the report sheet, map pins, alerts ahead and the still-there prompt all read this list.
 */
export const ENABLED_REPORT_TYPES: readonly ReportType[] = ['traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure'];

/** Bookable days ahead (0 = today). The product is built around "tomorrow". */
export const MAX_BOOKING_DAYS_AHEAD = 7;

/**
 * Public, free OpenStreetMap services used during development.
 * NOT for production traffic — see docs/COSTS.md for the self-hosted / paid replacements.
 */
export const OSM_SERVICES = {
  osrmBaseUrl: process.env.EXPO_PUBLIC_OSRM_URL ?? 'https://router.project-osrm.org',
  photonBaseUrl: process.env.EXPO_PUBLIC_PHOTON_URL ?? 'https://photon.komoot.io',
  /** Vector tiles for the web map (maplibre). */
  webMapStyleLight: process.env.EXPO_PUBLIC_MAP_STYLE_LIGHT ?? 'https://tiles.openfreemap.org/styles/liberty',
  webMapStyleDark: process.env.EXPO_PUBLIC_MAP_STYLE_DARK ?? 'https://tiles.openfreemap.org/styles/dark',
} as const;
