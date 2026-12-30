/**
 * App start-up: `useAppBootstrap()` → `{ ready }`. The root layout keeps the splash up until it is ready.
 *
 * Runs once per app run, in this order:
 * 1. Loads the saved settings and session flags (the defaults when they cannot be read), then the last
 *    known position.
 * 2. Web screenshot params (below); `wm_fresh` first wipes the local state and the demo data.
 * 3. Demo mode: builds the demo world around the user on first launch (`services.demo.ensureSeeded`),
 *    around the last known position, else Baghdad. There is no GPS fix yet at start-up, so a world
 *    built on that guess moves once to the user's first fix when it comes within RELOCATE_WINDOW_MS and
 *    lies more than RELOCATE_DISTANCE_M away (SPEC §8: "seeded around the user's location"). By then
 *    the user has only been through onboarding (their account is kept).
 * 4. Restores the session (`services.auth.getSession()`); `wm_demo=1` signs in the demo user instead.
 * 5. In the background: notification display settings, the location permission state.
 *
 * Never throws and never waits forever: a step that fails or hangs is logged and skipped, and a session
 * that cannot be restored counts as signed out.
 *
 * Web + demo only, for screenshots (scripts/web-check.mjs):
 *   ?wm_demo=1            signed-in demo user ("Noor Hassan"), onboarding complete
 *   &lang=en|ar|ckb       UI language
 *   &theme=light|dark     appearance
 *   &driver=1             the demo user is a verified driver (trips tomorrow, rider requests), in driver mode
 *   ?wm_fresh=1           wipe local state and demo data: first launch (language screen)
 */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { IS_DEMO } from '@/config/app';
import { services } from '@/services';
import { selectEffectiveFix, useLocationStore } from '@/stores/location-store';
import { useSessionStore } from '@/stores/session-store';
import { type ThemePreference, useSettingsStore } from '@/stores/settings-store';
import { distanceM } from '@/utils/geo';
import { logger } from '@/utils/logger';

import { refreshLocationPermission } from './location';
import { configureNotifications } from './notifications';
import { isBackendQuery } from './queries/query-keys';
import { queryClient } from './query-client';
import type { LanguageCode, LatLng } from './types';

export const DEMO_USER_ID = 'demo-me';

/** A start-up step still running after this long is skipped (logged), so the splash never hangs. */
export const STEP_TIMEOUT_MS = 8000;
/** A demo world built on a guess follows the user's first GPS fix only if it comes this soon… */
export const RELOCATE_WINDOW_MS = 10 * 60_000;
/** …and this far from the guess (another town: the demo backend re-seeds from the same distance). */
export const RELOCATE_DISTANCE_M = 20_000;

export interface DemoParams {
  demo: boolean;
  fresh: boolean;
  driver: boolean;
  lang?: LanguageCode;
  theme?: Exclude<ThemePreference, 'system'>;
}

export function parseDemoParams(search: string): DemoParams {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const lang = q.get('lang');
  const theme = q.get('theme');
  return {
    demo: q.get('wm_demo') === '1',
    fresh: q.get('wm_fresh') === '1',
    driver: q.get('driver') === '1',
    lang: lang === 'en' || lang === 'ar' || lang === 'ckb' ? lang : undefined,
    theme: theme === 'light' || theme === 'dark' ? theme : undefined,
  };
}

/**
 * Screenshot params are honoured only on web in demo mode, never in native or live builds.
 * `search` defaults to the page's query string.
 */
export function readDemoParams(search?: string): DemoParams | null {
  if (Platform.OS !== 'web' || !IS_DEMO) return null;
  const query = search ?? (typeof window === 'undefined' || !window.location ? '' : window.location.search);
  const params = parseDemoParams(query);
  return params.demo || params.fresh || params.lang || params.theme ? params : null;
}

/** A store saved on the device with zustand `persist`; `hydrated` is set once loading ended, read or not. */
interface SavedStore {
  getState(): { hydrated: boolean };
  subscribe(listener: (state: { hydrated: boolean }) => void): () => void;
  persist: { hasHydrated(): boolean };
}

/**
 * Waits until a store has loaded its saved values; false when they could not be read. The store then
 * keeps its defaults, which it also saves over the unreadable value, so the next start reads them.
 * (zustand calls only `onRehydrateStorage` on a failed read: `hasHydrated()` stays false and the
 * "finish" listeners never run, so `hydrated` is what tells that loading ended.)
 */
async function loadSaved(store: SavedStore): Promise<boolean> {
  if (!store.getState().hydrated) {
    await new Promise<void>((resolve) => {
      const unsubscribe = store.subscribe((state) => {
        if (!state.hydrated) return;
        unsubscribe();
        resolve();
      });
    });
  }
  // `hydrated` is set just before `hasHydrated()` turns true, so this runs a moment after it.
  return store.persist.hasHydrated();
}

/** The saved settings and session flags. */
async function loadSavedState(): Promise<void> {
  const [settingsRead, sessionRead] = await Promise.all([loadSaved(useSettingsStore), loadSaved(useSessionStore)]);
  if (!settingsRead) logger.warn('start-up: saved settings could not be read');
  if (!sessionRead) logger.warn('start-up: saved session flags could not be read');
}

/**
 * The store side of the screenshot params: wipe (`fresh`), language, theme, and for `demo` a user who
 * finished onboarding. The demo sign-in itself goes through the demo backend (`runBootstrap`).
 */
export function applyDemoParams(params: DemoParams): void {
  const settings = useSettingsStore.getState();
  const session = useSessionStore.getState();
  if (params.fresh) {
    settings.reset();
    session.resetAll();
  }
  // A fresh start shows the language screen, so `lang` is only applied to non-fresh starts.
  if (params.lang && !params.fresh) settings.setLanguage(params.lang);
  if (params.theme) settings.setTheme(params.theme);
  if (params.demo) {
    if (!useSettingsStore.getState().language) settings.setLanguage('en');
    session.markWelcomeSeen();
    session.markPermissionsSeen();
  }
}

/** Runs one start-up step: its result, or undefined when it is not available, fails or hangs (logged). */
async function step<T>(name: string, run: () => Promise<T> | undefined): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const work = run();
    if (!work) return undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        logger.warn(`start-up: ${name} timed out`);
        resolve(undefined);
      }, STEP_TIMEOUT_MS);
    });
    return await Promise.race([work, timeout]);
  } catch (e) {
    logger.warn(`start-up: ${name} failed`, e);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** `wm_demo=1`: signs in the seeded demo user; `driver` also makes them a verified driver, in driver mode. */
async function signInDemoUser(driver: boolean): Promise<void> {
  const session = await step('demo sign-in', () => services.demo?.signInDemoUser?.({ driver }));
  if (!session) return;
  const store = useSessionStore.getState();
  store.setSignedIn(session.userId, { profileComplete: true });
  store.setDriverMode(driver);
}

/** The session saved on the device, if it is still valid; otherwise signed out. */
async function restoreSession(): Promise<void> {
  const session = await step('session restore', () => services.auth.getSession());
  const store = useSessionStore.getState();
  if (session) store.setSignedIn(session.userId);
  else store.setSignedOut();
}

/**
 * Moves a demo world built on a guess to the user's first GPS fix (see the file comment). `afterMove`
 * restores what moving drops: the demo user's driver profile for `wm_demo=1&driver=1`.
 */
function followFirstFix(guess: LatLng, afterMove?: () => Promise<void>): void {
  const until = Date.now() + RELOCATE_WINDOW_MS;
  const unsubscribe = useLocationStore.subscribe(({ gps }) => {
    if (!gps) return;
    stopFollowing();
    if (Date.now() > until || distanceM(gps.coords, guess) <= RELOCATE_DISTANCE_M) return;
    void moveDemoWorld(gps.coords, afterMove);
  });
  stopFirstFixWatch = unsubscribe;
}

let stopFirstFixWatch: (() => void) | null = null;

function stopFollowing(): void {
  stopFirstFixWatch?.();
  stopFirstFixWatch = null;
}

async function moveDemoWorld(center: LatLng, afterMove?: () => Promise<void>): Promise<void> {
  const demo = services.demo;
  if (!demo) return;
  try {
    // Not `seedAround`: `relocateUnused` leaves a world the user has already made content in alone.
    if (!(await (demo.relocateUnused?.(center) ?? demo.seedAround(center).then(() => true)))) return;
  } catch (e) {
    logger.warn('start-up: could not move the demo world', e);
    return;
  }
  await afterMove?.();
  // Everything the screens fetched so far came from the old world.
  await queryClient.invalidateQueries({ predicate: isBackendQuery });
}

/** The start-up sequence (see the file comment). Never rejects. Exported for tests; the app uses `useAppBootstrap`. */
export async function runBootstrap(params: DemoParams | null): Promise<void> {
  stopFollowing();
  try {
    await step('saved state', loadSavedState);
    void configureNotifications();
    void refreshLocationPermission();
    await step('last known position', () => useLocationStore.getState().loadLastKnown());

    if (params?.fresh) await step('demo reset', () => services.demo?.reset());
    if (params) applyDemoParams(params);

    const guess = selectEffectiveFix(useLocationStore.getState()).coords;
    const seeded = await step('demo seed', () => services.demo?.ensureSeeded?.(guess));

    const demoSignIn = params?.demo ? () => signInDemoUser(params.driver) : undefined;
    if (demoSignIn) await demoSignIn();
    if (useSessionStore.getState().status === 'unknown') await restoreSession();

    // A world built during this start-up (or wiped by `wm_fresh`) is still nobody's.
    if (seeded || params?.fresh) followFirstFix(guess, demoSignIn);
  } catch (e) {
    logger.error('start-up failed', e);
  } finally {
    // Whatever happened, the app starts: the guards wait for a known session.
    if (useSessionStore.getState().status === 'unknown') useSessionStore.getState().setSignedOut();
  }
}

let startup: Promise<void> | null = null;

/** Once per app run, even when the root mounts twice (React strict mode in development). */
function startOnce(): Promise<void> {
  startup ??= runBootstrap(readDemoParams());
  return startup;
}

export function useAppBootstrap(): { ready: boolean } {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void startOnce().then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return { ready };
}
