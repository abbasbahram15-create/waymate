/**
 * Haptic feedback. Silent by design: Axiaway never plays sounds, so touch feedback carries meaning.
 * A no-op on web. Failures (no vibration motor, power saving) are ignored.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' | 'selection' | 'double';

const DOUBLE_TAP_GAP_MS = 120;

function play(kind: Exclude<HapticKind, 'double'>): Promise<void> {
  switch (kind) {
    case 'light':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case 'medium':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    case 'heavy':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    case 'success':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case 'warning':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    case 'error':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    case 'selection':
      return Haptics.selectionAsync();
  }
}

function playSafely(kind: Exclude<HapticKind, 'double'>): void {
  play(kind).catch(() => undefined);
}

/** `double` = two light taps 120 ms apart (navigation: "turn now"). */
export function haptic(kind: HapticKind): void {
  if (Platform.OS === 'web') return;
  if (kind === 'double') {
    playSafely('light');
    setTimeout(() => playSafely('light'), DOUBLE_TAP_GAP_MS);
    return;
  }
  playSafely(kind);
}
