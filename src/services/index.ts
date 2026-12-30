/**
 * The single services instance the app uses.
 *
 * Demo mode (default): in-memory mock backend seeded for Iraq (`./mock`), with real routing (OSRM) and
 * place search (Photon) from the public OpenStreetMap services (`./osm`), which fall back to offline
 * estimates / curated places when unreachable.
 * Live mode (EXPO_PUBLIC_BACKEND=live): the Axiaway API server (`backend/`) at EXPO_PUBLIC_API_URL, through
 * `./live` (same OSM routing and place search).
 *
 * Screens must import `services` (or the query hooks in `./queries`) — never `./mock` directly.
 */
import { Platform } from 'react-native';

import { API_URL, APP_NAME, USE_LIVE_BACKEND } from '@/config/app';
import { i18n } from '@/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

import type { Services } from './contracts';
import { createLiveServices } from './live';
import { deviceAppState, deviceSessionStorage, prepareAvatarImage } from './live/native';
import { createMockServices } from './mock';
import { createHttpClient } from './osm/http';
import { createOsrmRouting } from './osm/osrm-routing';
import { createPhotonGeocoding } from './osm/photon-geocoding';
import type { LanguageCode } from './types';

const currentLanguage = (): LanguageCode => (i18n.language === 'ar' || i18n.language === 'ckb' ? i18n.language : 'en');

/** One HTTP client (shared cache, de-duplication). Browsers do not let pages set a User-Agent. */
const osmHttp = createHttpClient({ userAgent: Platform.OS === 'web' ? undefined : `${APP_NAME}/1.0 (demo; React Native)` });

const routing = createOsrmRouting({ http: osmHttp });
// `none`: offline errors reach `usePlaceSearch`, which shows curated places with an offline hint.
const geocoding = createPhotonGeocoding({ http: osmHttp, fallback: 'none', defaultLanguage: currentLanguage });

export const services: Services = USE_LIVE_BACKEND
  ? createLiveServices({
      baseUrl: API_URL,
      language: currentLanguage,
      sessionStorage: deviceSessionStorage(),
      appState: deviceAppState,
      prepareImage: prepareAvatarImage,
      routing,
      geocoding,
      isGhost: () => useSettingsStore.getState().privacy.visibility === 'ghost',
      // The server refused the saved session (expired, revoked, account deleted elsewhere): back to sign-in.
      onSessionEnded: () => {
        if (useSessionStore.getState().status === 'signedIn') useSessionStore.getState().setSignedOut();
      },
    })
  : createMockServices({ routing, geocoding });

export * from './contracts';
export type * from './types';
