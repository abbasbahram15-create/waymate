/**
 * The UI language and its writing direction.
 *
 * The settings store is the source of truth (`language`, null until the user picks one → English text).
 *
 * Direction:
 * - Web: `<html dir lang>` (the ThemeProvider also wraps the app in a `dir` boundary); it switches live.
 * - Native: React Native picks the direction once per start: `forceRTL || (allowRTL && the phone's
 *   language is RTL)` (on iOS, the app's preferred localization; Axiaway is localised for ar and ckb).
 *   `applyNativeDirection` writes BOTH flags from the app language, so the phone's language stops
 *   mattering: English stays left to right on an Arabic or Kurdish phone, and Arabic and Kurdish are
 *   right to left on an English one. A running session only changes direction by reloading:
 *   - `setAppLanguage` reloads when the user's choice flips the direction;
 *   - `settleLaunchDirection` (root layout, under the splash) reloads once when the stored language and
 *     the session disagree, e.g. after an update from a build that wrote the flags differently. A
 *     stored marker makes sure it never reloads twice in a row for the same direction.
 * - While no language is chosen (the language screen), the flags are left alone, so the picker keeps
 *   the phone's own direction.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import { useEffect, useLayoutEffect, useState } from 'react';
import { DevSettings, I18nManager, Platform } from 'react-native';

import { RTL_LANGUAGES } from '@/config/app';
import type { LanguageCode } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';
import { logger } from '@/utils/logger';

import { i18n } from './index';

type Direction = 'rtl' | 'ltr';

/** Gives the persisted settings store time to write before the JS runtime reloads. */
const PERSIST_FLUSH_MS = 250;
/** The direction the app last reloaded into; cleared once a start lands in the stored language's direction. */
const RELOAD_MARKER_KEY = 'axiaway.direction-reload';

export function isRTLLanguage(language: LanguageCode): boolean {
  return RTL_LANGUAGES.includes(language);
}

function directionOf(language: LanguageCode): Direction {
  return isRTLLanguage(language) ? 'rtl' : 'ltr';
}

/** Web only: mirrors the language on `<html dir lang>` (portals such as modals inherit it). */
export function applyDocumentLanguage(language: LanguageCode): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const root = document.documentElement;
  const dir = directionOf(language);
  if (root.dir !== dir) root.dir = dir;
  if (root.lang !== language) root.lang = language;
}

/**
 * Native only: makes the next start lay out in the language's direction, whatever the phone's language.
 * Returns true when the running session has the other direction (only a reload applies it).
 */
function applyNativeDirection(language: LanguageCode): boolean {
  if (Platform.OS === 'web') return false;
  const rtl = isRTLLanguage(language);
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  return I18nManager.isRTL !== rtl;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readReloadMarker(): Promise<Direction | null> {
  try {
    const value = await AsyncStorage.getItem(RELOAD_MARKER_KEY);
    return value === 'rtl' || value === 'ltr' ? value : null;
  } catch {
    return null;
  }
}

async function writeReloadMarker(direction: Direction | null): Promise<void> {
  try {
    if (direction) await AsyncStorage.setItem(RELOAD_MARKER_KEY, direction);
    else await AsyncStorage.removeItem(RELOAD_MARKER_KEY);
  } catch {
    // Storage trouble only costs the loop guard; the direction itself is in the native flags.
  }
}

/** Reloads the JS runtime so the new direction applies. False if no reload was possible. */
async function reloadInto(direction: Direction): Promise<boolean> {
  await writeReloadMarker(direction);
  await wait(PERSIST_FLUSH_MS);
  try {
    await reloadAppAsync('Layout direction changed');
    return true;
  } catch {
    try {
      DevSettings.reload('Layout direction changed');
      return true;
    } catch (error) {
      logger.warn('Could not reload to change the layout direction', error);
      return false;
    }
  }
}

/** Switches the whole app to `language` (reloads native apps when the direction flips). */
export async function setAppLanguage(language: LanguageCode): Promise<void> {
  useSettingsStore.getState().setLanguage(language);
  if (i18n.language !== language) await i18n.changeLanguage(language);
  applyDocumentLanguage(language);
  if (applyNativeDirection(language)) await reloadInto(directionOf(language));
}

/**
 * Start-up check (native): call once the settings are loaded and before the app is shown. Writes the
 * direction flags for the stored language and, if this session started in the other direction,
 * reloads once (`'reloading'`; keep the splash up). Never reloads twice in a row for the same
 * direction, so a build where a reload cannot change it still opens (`'settled'`).
 */
export async function settleLaunchDirection(): Promise<'settled' | 'reloading'> {
  if (Platform.OS === 'web') return 'settled';
  const language = useSettingsStore.getState().language;
  if (language == null) return 'settled';
  const target = directionOf(language);
  const mismatch = applyNativeDirection(language);
  const lastReload = await readReloadMarker();
  if (!mismatch) {
    if (lastReload) await writeReloadMarker(null);
    return 'settled';
  }
  if (lastReload === target) {
    logger.warn('Layout direction still differs from the language after a reload; not reloading again', { target });
    return 'settled';
  }
  return (await reloadInto(target)) ? 'reloading' : 'settled';
}

/**
 * Root layout: false until the start-up direction check is done (true at once on web). Stays false
 * while a reload into the right direction is on its way, so the splash covers it.
 */
export function useLaunchDirection(ready: boolean): boolean {
  const [settled, setSettled] = useState(Platform.OS === 'web');
  useEffect(() => {
    if (!ready || settled) return;
    let cancelled = false;
    void settleLaunchDirection().then((result) => {
      if (!cancelled && result === 'settled') setSettled(true);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, settled]);
  return settled;
}

export interface AppLanguage {
  language: LanguageCode;
  /** True when the language is written right to left (Arabic, Kurdish). */
  isRTL: boolean;
  setLanguage(language: LanguageCode): Promise<void>;
}

export function useAppLanguage(): AppLanguage {
  const language = useSettingsStore((s) => s.language) ?? 'en';
  return { language, isRTL: isRTLLanguage(language), setLanguage: setAppLanguage };
}

/**
 * Keeps i18next, `<html dir lang>` (web) and the native direction flags in step with the stored
 * language (after the store loads, after demo URL params, after a reset). Mounted by the ThemeProvider;
 * runs before paint so text and direction never disagree on screen. Never reloads, and leaves the
 * native flags alone while no language is chosen.
 */
export function useLanguageSync(): void {
  const stored = useSettingsStore((s) => s.language);
  const language = stored ?? 'en';
  useLayoutEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language);
    applyDocumentLanguage(language);
    if (stored != null) applyNativeDirection(stored);
  }, [language, stored]);
}
