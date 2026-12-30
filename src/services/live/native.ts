/**
 * Device wiring for the live backend: where the session is kept, the app's foreground state, and how a
 * picked profile photo is made small enough to send.
 * Phones keep the session in SecureStore (Keychain / Keystore); the web build keeps it in localStorage
 * (through AsyncStorage), as browsers offer nothing safer to a page.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

import { ServiceError } from '../contracts';
import type { AppStateSource } from './realtime';
import { AVATAR_MAX_CHARS } from './services';
import { parseStoredSession, type SessionStorage } from './session';

/** Separate from the demo backend's token key, so switching backends never sends one's token to the other. */
const SESSION_KEY = 'axiaway.live-session';

export function deviceSessionStorage(): SessionStorage {
  if (Platform.OS === 'web') {
    return {
      load: async () => parseStoredSession(await AsyncStorage.getItem(SESSION_KEY)),
      save: (session) => AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session)),
      clear: () => AsyncStorage.removeItem(SESSION_KEY),
    };
  }
  return {
    load: async () => parseStoredSession(await SecureStore.getItemAsync(SESSION_KEY)),
    save: (session) => SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session)),
    clear: () => SecureStore.deleteItemAsync(SESSION_KEY),
  };
}

export const deviceAppState: AppStateSource = AppState;

/**
 * Longest side (pixels) and JPEG quality of a profile photo, tried in order until the data URI fits the
 * server's limit. Avatars are shown at most 96 points wide, so 512 px is sharp on every screen.
 */
export const AVATAR_ATTEMPTS: readonly { side: number; compress: number }[] = [
  { side: 512, compress: 0.7 },
  { side: 384, compress: 0.6 },
  { side: 256, compress: 0.5 },
];

function resized(original: ImageRef, side: number): ImageRef | Promise<ImageRef> {
  if (Math.max(original.width, original.height) <= side) return original;
  const size = original.width >= original.height ? { width: side, height: null } : { width: null, height: side };
  return ImageManipulator.manipulate(original).resize(size).renderAsync();
}

/**
 * A picked photo as a small JPEG data URI for `profile.updateMe`. Re-encoding also drops the file's
 * metadata, such as the GPS position where the photo was taken.
 */
export async function prepareAvatarImage(uri: string): Promise<string> {
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  for (const { side, compress } of AVATAR_ATTEMPTS) {
    const image = await resized(original, side);
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
    if (!saved.base64) continue;
    const dataUri = `data:image/jpeg;base64,${saved.base64.replace(/^data:[^,]*,/, '')}`;
    if (dataUri.length <= AVATAR_MAX_CHARS) return dataUri;
  }
  throw new ServiceError('invalid_input', 'Photo too large', { details: { field: 'avatarUrl', issues: ['too_big'] } });
}
