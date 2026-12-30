/**
 * Keyboard and screen-reader state helpers for kit controls.
 *
 * Web (react-native-web) presses a focused Pressable with Enter, and with Space only when its role is
 * `button`; arrow keys do nothing on their own. Switches, tabs, radio buttons, sliders and spin buttons
 * need the keys the WAI-ARIA Authoring Practices give them, so the kit handles those keys itself, on
 * web only: on iOS and Android, VoiceOver, TalkBack and the systems' own keyboard support drive these
 * controls (a second handler there could act twice).
 *
 * Arrow keys follow the screen: the controls mirror in right-to-left layouts, so there the left arrow
 * goes to the next option and raises a value.
 */
import { Platform, type KeyDownEvent } from 'react-native';

/** True where the kit adds its own keyboard handling (the web build). */
export const HANDLES_KEYS = Platform.OS === 'web';

export type ListMove = 'next' | 'previous' | 'first' | 'last';
export type ValueMove = 'increase' | 'decrease' | 'min' | 'max';
/** How a group of options is laid out: tabs are horizontal, radio buttons answer to every arrow. */
export type Orientation = 'horizontal' | 'vertical' | 'both';

export function isSpaceKey(key: string): boolean {
  return key === ' ' || key === 'Spacebar';
}

/** Arrow keys, Home and End → a move through a group of options (tabs, radio buttons); null for other keys. */
export function listMoveForKey(key: string, isRTL: boolean, orientation: Orientation): ListMove | null {
  const horizontal = orientation !== 'vertical';
  const vertical = orientation !== 'horizontal';
  switch (key) {
    case 'ArrowRight':
      return horizontal ? (isRTL ? 'previous' : 'next') : null;
    case 'ArrowLeft':
      return horizontal ? (isRTL ? 'next' : 'previous') : null;
    case 'ArrowDown':
      return vertical ? 'next' : null;
    case 'ArrowUp':
      return vertical ? 'previous' : null;
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    default:
      return null;
  }
}

/** The option a move lands on (arrows wrap around); -1 in an empty group. */
export function indexAfterMove(move: ListMove, index: number, count: number): number {
  if (count <= 0) return -1;
  switch (move) {
    case 'first':
      return 0;
    case 'last':
      return count - 1;
    case 'next':
      return (index + 1) % count;
    case 'previous':
      return (index - 1 + count) % count;
  }
}

/** Arrow keys, Page Up/Down, Home and End → a change of a slider's or spin button's value; null for other keys. */
export function valueMoveForKey(key: string, isRTL: boolean): ValueMove | null {
  switch (key) {
    case 'ArrowUp':
    case 'PageUp':
      return 'increase';
    case 'ArrowDown':
    case 'PageDown':
      return 'decrease';
    case 'ArrowRight':
      return isRTL ? 'decrease' : 'increase';
    case 'ArrowLeft':
      return isRTL ? 'increase' : 'decrease';
    case 'Home':
      return 'min';
    case 'End':
      return 'max';
    default:
      return null;
  }
}

/** The value after a move, kept within `min`..`max`. */
export function valueAfterMove(move: ValueMove, value: number, min: number, max: number, step = 1): number {
  const next = move === 'min' ? min : move === 'max' ? max : value + (move === 'increase' ? step : -step);
  return Math.min(max, Math.max(min, next));
}

/**
 * An `onKeyDown` for the web build (undefined elsewhere). `handle` gets the key and whether it is a
 * held-down repeat, and returns true when it used the key: the browser's default (Space and the arrows
 * scroll the page) is then prevented. Keys pressed with Alt, Ctrl or Cmd are left to the browser.
 */
export function webKeyDown(handle: (key: string, repeat: boolean) => boolean): ((event: KeyDownEvent) => void) | undefined {
  if (!HANDLES_KEYS) return undefined;
  return (event) => {
    const { key, altKey, ctrlKey, metaKey, repeat } = event.nativeEvent;
    if (altKey || ctrlKey || metaKey) return;
    if (handle(key, repeat === true)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
}

/**
 * Accessibility props for the on/off state of a toggle button (a filter chip, a map-layer button).
 * Web: `aria-pressed`, the toggle-button state (react-native-web writes it to the DOM; React Native's
 * types do not list it). iOS and Android: the selected state, which VoiceOver and TalkBack read as
 * "selected". Nothing when `selected` is undefined: a plain button has no on/off state.
 */
export function toggleState(selected: boolean | undefined): object {
  if (selected === undefined) return {};
  return Platform.OS === 'web' ? { 'aria-pressed': selected } : { 'aria-selected': selected };
}
