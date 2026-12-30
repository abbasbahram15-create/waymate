/**
 * Toasts: one at a time, inverse colours, at the bottom of the screen; a new toast replaces the current one.
 *
 * `useToast()` works from every screen and presentation. On iOS the toast is drawn in a window-level
 * overlay (react-native-screens `FullWindowOverlay`), mounted only while a toast is up and again for each
 * new toast, so it sits above native modals (`modal`, `fullScreenModal`, form sheets) and the kit's
 * sheets and dialogs. On Android and web, modal screens are part of the app's own view tree, so a
 * plain layer above the navigator is enough; a kit Sheet or dialog is its own layer there, so give
 * feedback inside an open sheet, or after it closes (confirm, prompt and action sheets resolve once
 * they are closed).
 *
 * Accessibility: native screen readers hear the message when it appears (with the action's name, if it
 * has one). A toast with an action keeps the message and the action as separate elements, so VoiceOver
 * and TalkBack can reach the action, and stays at least SCREEN_READER_ACTION_MS while a screen reader
 * is on. An action is a shortcut (such as Undo), never the only way to do something.
 */
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

import { useTheme } from '@/theme';
import { layout, palette, radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import type { IconSpec } from './icon';
import { Icon } from './icon';
import { Text } from './text';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  action?: { label: string; onPress: () => void };
  /** Default 3000 ms (5000 ms with an action; with an action and a screen reader on, at least 10 s). */
  durationMs?: number;
}

export interface ToastApi {
  show(options: ToastOptions): void;
  hide(): void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}

const ENTER_MS = 280;
const EXIT_MS = 220;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER = FadeInDown.duration(ENTER_MS).easing(EASE_OUT);
const EXIT = FadeOutDown.duration(EXIT_MS).easing(EASE_OUT);

const DEFAULT_MS = 3000;
const ACTION_MS = 5000;
/** Time to find and use a toast's action with VoiceOver or TalkBack. */
export const SCREEN_READER_ACTION_MS = 10_000;
/** iOS: the overlay outlives its toast by the exit animation. */
const OVERLAY_LINGER_MS = EXIT_MS + 80;

const TONE_ICON: Record<ToastTone, IconSpec> = {
  neutral: { name: 'information-circle' },
  success: { name: 'checkmark-circle' },
  warning: { name: 'alert-circle' },
  danger: { name: 'close-circle' },
};

const TONE_HAPTIC = { neutral: null, success: 'success', warning: 'warning', danger: 'error' } as const;

interface ActiveToast extends ToastOptions {
  id: number;
}

function toastDuration(toast: ToastOptions, screenReader: boolean): number {
  const base = toast.durationMs ?? (toast.action ? ACTION_MS : DEFAULT_MS);
  return toast.action && screenReader ? Math.max(base, SCREEN_READER_ACTION_MS) : base;
}

/**
 * Whether VoiceOver or TalkBack is on. Always false on web: browsers do not say whether a screen reader
 * is running (react-native-web answers true for everyone).
 */
function useScreenReaderEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    AccessibilityInfo.isScreenReaderEnabled().then(
      (value) => {
        if (active) setEnabled(value === true);
      },
      () => undefined,
    );
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', (value: boolean) => setEnabled(value));
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

export interface ToastProviderProps {
  children: ReactNode;
  /** Distance above the bottom safe area (clears the tab bar and the 56 high Report button above it). Default 136. */
  bottomOffset?: number;
}

export function ToastProvider({ children, bottomOffset = 136 }: ToastProviderProps) {
  const { t } = useTranslation('common');
  const [toast, setToast] = useState<ActiveToast | null>(null);
  // iOS: the toast the window overlay was mounted for. A new toast mounts a new overlay, so it lands
  // above any modal presented since the last one.
  const [overlayFor, setOverlayFor] = useState<number | null>(null);
  const lastId = useRef(0);
  const screenReader = useScreenReaderEnabled();

  const api: ToastApi = {
    show(options) {
      const kind = TONE_HAPTIC[options.tone ?? 'neutral'];
      if (kind) haptic(kind);
      if (Platform.OS !== 'web') {
        AccessibilityInfo.announceForAccessibility(
          options.action ? t('a11y.toastAction', { message: options.message, action: options.action.label }) : options.message,
        );
      }
      lastId.current += 1;
      const id = lastId.current;
      setToast({ ...options, id });
      setOverlayFor(id);
    },
    hide() {
      setToast(null);
    },
  };

  const id = toast?.id;
  const duration = toast ? toastDuration(toast, screenReader) : 0;
  useEffect(() => {
    if (id == null) return;
    const timer = setTimeout(() => setToast((current) => (current?.id === id ? null : current)), duration);
    return () => clearTimeout(timer);
  }, [id, duration]);

  const overlayIdle = toast == null && overlayFor != null;
  useEffect(() => {
    if (!overlayIdle) return;
    const timer = setTimeout(() => setOverlayFor(null), OVERLAY_LINGER_MS);
    return () => clearTimeout(timer);
  }, [overlayIdle]);

  const layer = (
    <View style={styles.layer}>
      {toast && <ToastView key={toast.id} toast={toast} bottomOffset={bottomOffset} onDismiss={() => setToast(null)} />}
    </View>
  );

  return (
    <ToastContext value={api}>
      <View style={styles.fill}>
        {children}
        {Platform.OS === 'ios'
          ? overlayFor != null && (
              // Not modal for VoiceOver: the rest of the screen stays reachable while a toast is up.
              <FullWindowOverlay key={overlayFor} unstable_accessibilityContainerViewIsModal={false}>
                {layer}
              </FullWindowOverlay>
            )
          : layer}
      </View>
    </ToastContext>
  );
}

function ToastView({ toast, bottomOffset, onDismiss }: { toast: ActiveToast; bottomOffset: number; onDismiss: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const tone = toast.tone ?? 'neutral';
  const action = toast.action;
  // Inverse surface (dark toast in light mode, light toast in dark mode) with the other scheme's accents.
  const inverse = palette[theme.scheme === 'light' ? 'dark' : 'light'];
  const bg = theme.colors.text;
  const fg = theme.colors.bg;
  const toneColor: Record<ToastTone, string> = {
    neutral: inverse.primary,
    success: inverse.success,
    warning: inverse.warning,
    danger: inverse.danger,
  };
  const actionColor = theme.scheme === 'light' ? inverse.accent : inverse.primary;

  return (
    <Animated.View entering={ENTER} exiting={EXIT} style={[styles.wrap, { bottom: insets.bottom + bottomOffset }]}>
      <Pressable
        onPress={onDismiss}
        onAccessibilityEscape={onDismiss}
        // Without an action the toast is one element. With one, an accessible wrapper would swallow the
        // action button, so the message and the action are separate elements.
        accessible={!action}
        accessibilityRole={action ? undefined : 'alert'}
        accessibilityLabel={action ? undefined : toast.message}
        accessibilityLiveRegion="polite"
        // Web: tapping dismisses, but the toast is not a tab stop of its own (its action is).
        tabIndex={Platform.OS === 'web' ? -1 : undefined}
        style={[styles.toast, { backgroundColor: bg, boxShadow: theme.shadows.raised }]}
      >
        <Icon {...TONE_ICON[tone]} size={22} color={toneColor[tone]} />
        <Text
          variant="callout"
          weight="600"
          style={[styles.message, { color: fg }]}
          numberOfLines={3}
          accessibilityRole={action ? 'alert' : undefined}
        >
          {toast.message}
        </Text>
        {action && (
          <Pressable
            onPress={() => {
              haptic('light');
              action.onPress();
              onDismiss();
            }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Text variant="callout" weight="700" style={{ color: actionColor }}>
              {action.label}
            </Text>
          </Pressable>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  layer: { ...StyleSheet.absoluteFill, pointerEvents: 'box-none' },
  wrap: {
    pointerEvents: 'box-none',
    position: 'absolute',
    start: spacing.md,
    end: spacing.md,
    alignItems: 'center',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
  },
  message: { flex: 1 },
  action: { paddingHorizontal: spacing.xxs, minHeight: 32, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
