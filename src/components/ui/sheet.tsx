import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { DirectionBoundary, useTheme } from '@/theme';
import { layout, motion, radius, spacing } from '@/theme/tokens';

import { Text } from './text';

export interface SheetProps {
  visible: boolean;
  /** Called when the user drags it down, taps the scrim or presses back. Set `visible` to false. */
  onClose: () => void;
  title?: string;
  /** `auto` fits the content (up to almost full height), `half` is half the screen, `full` nearly all of it. */
  snap?: 'auto' | 'half' | 'full';
  /** Sticky area under the content (actions), above the home indicator and keyboard. */
  footer?: ReactNode;
  children?: ReactNode;
  /** Called once the closing animation has finished (e.g. to open something else next). */
  onDismissed?: () => void;
  /** Whether drag, scrim and back may close it (default true). */
  dismissible?: boolean;
  testID?: string;
}

/** Hidden part below the screen edge, so the opening spring never shows a gap under the sheet. */
const TAIL = 48;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const CLOSE_MS = 220;

/** Where a flick would come to rest (exponential decay), so a quick short swipe still dismisses. */
function project(velocity: number): number {
  'worklet';
  const rate = 0.998;
  return ((velocity / 1000) * rate) / (1 - rate);
}

/** Dragging up past the top resists instead of stopping dead. */
function rubberband(overshoot: number, dimension: number): number {
  'worklet';
  const c = 0.55;
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

/**
 * Bottom sheet: scrim, spring in, drag the handle/title down (or tap the scrim, or press back) to
 * close. Content scrolls; the footer stays visible. With Reduce Motion it fades instead.
 */
export function Sheet({ visible, onClose, title, snap = 'auto', footer, children, onDismissed, dismissible = true, testID }: SheetProps) {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  // Stay mounted while the closing animation runs.
  const [present, setPresent] = useState(visible);
  if (visible && !present) setPresent(true);

  const translateY = useSharedValue(window.height);
  const sheetHeight = useSharedValue(window.height);
  const fade = useSharedValue(reduceMotion ? 0 : 1);
  const dragStart = useSharedValue(0);

  const finishClose = () => {
    setPresent(false);
    onDismissed?.();
  };
  const requestClose = () => {
    if (dismissible) onClose();
  };

  useEffect(() => {
    if (!present) return;
    if (visible) {
      if (reduceMotion) {
        translateY.set(0);
        fade.set(withTiming(1, { duration: motion.fadeMs }));
      } else {
        fade.set(1);
        translateY.set(withSpring(0, motion.spring));
      }
      return;
    }
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(finishClose);
    };
    if (reduceMotion) fade.set(withTiming(0, { duration: 150 }, done));
    else translateY.set(withTiming(sheetHeight.get() + TAIL, { duration: CLOSE_MS, easing: EASE_OUT }, done));
    // finishClose is recreated each render; the latest one is captured when closing starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, present, reduceMotion]);

  const pan = usePanGesture({
    enabled: dismissible && !reduceMotion,
    activeOffsetY: [-6, 6],
    onActivate: () => {
      'worklet';
      dragStart.set(translateY.get());
    },
    onUpdate: (e) => {
      'worklet';
      const next = dragStart.get() + e.translationY;
      translateY.set(next >= 0 ? next : rubberband(next, sheetHeight.get()));
    },
    onDeactivate: (e) => {
      'worklet';
      const projected = translateY.get() + project(e.velocityY);
      if (!e.canceled && projected > sheetHeight.get() * 0.35) {
        translateY.set(
          withTiming(sheetHeight.get() + TAIL, { duration: 200, easing: EASE_OUT }, (finished) => {
            if (finished) scheduleOnRN(onClose);
          }),
        );
      } else {
        translateY.set(withSpring(0, { ...motion.spring, velocity: e.velocityY }));
      }
    },
  });

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, sheetHeight.get()], [1, 0], Extrapolation.CLAMP) * fade.get(),
  }));
  const sheetStyle = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [{ translateY: translateY.get() }],
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    sheetHeight.set(e.nativeEvent.layout.height - TAIL);
  };

  const maxHeight = window.height - insets.top - spacing.xs;
  const height = snap === 'full' ? maxHeight : snap === 'half' ? Math.round(window.height * 0.5) + insets.bottom : undefined;
  const bottomPad = footer ? 0 : insets.bottom + spacing.md;

  return (
    <Modal
      transparent
      visible={present}
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
      testID={testID}
    >
      <GestureHandlerRootView style={styles.fill}>
        <DirectionBoundary style={styles.fill}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.overlay }, scrimStyle]}>
            <Pressable
              style={styles.fill}
              onPress={requestClose}
              accessibilityRole="button"
              accessibilityLabel={t('actions.close')}
              disabled={!dismissible}
            />
          </Animated.View>
          <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'web'} style={styles.keyboard}>
            <Animated.View
              onLayout={onLayout}
              accessibilityViewIsModal
              onAccessibilityEscape={requestClose}
              style={[
                styles.sheet,
                {
                  backgroundColor: theme.colors.surface,
                  maxHeight: maxHeight + TAIL,
                  height: height != null ? height + TAIL : undefined,
                  paddingBottom: TAIL,
                  marginBottom: -TAIL,
                },
                theme.scheme === 'dark' && { borderColor: theme.colors.border, borderWidth: 1 },
                sheetStyle,
              ]}
            >
              <GestureDetector gesture={pan}>
                <View style={styles.header} accessibilityHint={dismissible ? t('a11y.dragToClose') : undefined}>
                  <View style={[styles.handle, { backgroundColor: theme.colors.border }]} />
                  {title ? (
                    <Text variant="headline" accessibilityRole="header" style={styles.title}>
                      {title}
                    </Text>
                  ) : null}
                </View>
              </GestureDetector>
              <ScrollView
                style={height != null ? styles.fill : styles.autoScroll}
                contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                {children}
              </ScrollView>
              {footer != null && (
                <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>{footer}</View>
              )}
            </Animated.View>
          </KeyboardAvoidingView>
        </DirectionBoundary>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  keyboard: { flex: 1, justifyContent: 'flex-end', pointerEvents: 'box-none' },
  sheet: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    borderTopStartRadius: radius.xl,
    borderTopEndRadius: radius.xl,
    overflow: 'hidden',
  },
  header: { alignItems: 'center', paddingTop: spacing.xs, paddingBottom: spacing.xs, paddingHorizontal: layout.screenPadding },
  handle: { width: 40, height: 5, borderRadius: 3, marginBottom: spacing.xs },
  title: { alignSelf: 'stretch' },
  autoScroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: layout.screenPadding, paddingTop: spacing.xxs, gap: spacing.md },
  footer: { paddingHorizontal: layout.screenPadding, paddingTop: spacing.sm, gap: spacing.xs },
});
