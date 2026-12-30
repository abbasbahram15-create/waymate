import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { DirectionBoundary, useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

import { Button } from './button';
import { Text } from './text';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  /** Red confirm button (delete, block, cancel a booking). */
  destructive?: boolean;
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/** `const ok = await confirm({ title, confirmLabel, destructive: true })`. Resolves false on cancel/back. */
export function useConfirm(): ConfirmFn {
  const confirm = use(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used inside <DialogProvider>');
  return confirm;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmOptions | null>(null);
  const [visible, setVisible] = useState(false);
  const pending = useRef<((value: boolean) => void) | null>(null);

  const confirm: ConfirmFn = (options) =>
    new Promise<boolean>((resolve) => {
      pending.current?.(false);
      pending.current = resolve;
      setRequest(options);
      setVisible(true);
    });

  const answer = (value: boolean) => {
    pending.current?.(value);
    pending.current = null;
    setVisible(false);
  };

  return (
    <ConfirmContext value={confirm}>
      {children}
      {request && (
        <ConfirmDialog
          options={request}
          visible={visible}
          onAnswer={answer}
          onDismissed={() => {
            if (!pending.current) setRequest(null);
          }}
        />
      )}
    </ConfirmContext>
  );
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

function ConfirmDialog({
  options,
  visible,
  onAnswer,
  onDismissed,
}: {
  options: ConfirmOptions;
  visible: boolean;
  onAnswer: (value: boolean) => void;
  onDismissed: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const window = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [present, setPresent] = useState(visible);
  if (visible && !present) setPresent(true);

  const progress = useSharedValue(0);
  const finish = () => {
    setPresent(false);
    onDismissed();
  };
  useEffect(() => {
    if (!present) return;
    if (visible) {
      progress.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
      return;
    }
    progress.set(
      withTiming(0, { duration: 150, easing: EASE_OUT }, (finished) => {
        if (finished) scheduleOnRN(finish);
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, present]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: reduceMotion ? 1 : 0.96 + progress.get() * 0.04 }],
  }));

  return (
    <Modal transparent visible={present} animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => onAnswer(false)}>
      <DirectionBoundary style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.overlay }, scrimStyle]}>
          <Pressable style={styles.fill} onPress={() => onAnswer(false)} accessibilityRole="button" accessibilityLabel={t('actions.close')} />
        </Animated.View>
        <View style={styles.center}>
          <Animated.View
            accessibilityViewIsModal
            accessibilityRole="alert"
            onAccessibilityEscape={() => onAnswer(false)}
            style={[
              styles.card,
              { width: Math.min(360, window.width - spacing.xxl * 1.5), backgroundColor: theme.colors.surface, boxShadow: theme.shadows.raised },
              theme.scheme === 'dark' && { borderWidth: 1, borderColor: theme.colors.border },
              cardStyle,
            ]}
          >
            <View style={styles.text}>
              <Text variant="headline" accessibilityRole="header">
                {options.title}
              </Text>
              {options.message ? (
                <Text variant="body" color="textSecondary">
                  {options.message}
                </Text>
              ) : null}
            </View>
            <View style={styles.actions}>
              <Button
                title={options.confirmLabel}
                variant={options.destructive ? 'danger' : 'primary'}
                size="md"
                fullWidth
                onPress={() => onAnswer(true)}
              />
              <Button title={options.cancelLabel ?? t('actions.cancel')} variant="ghost" size="md" fullWidth onPress={() => onAnswer(false)} />
            </View>
          </Animated.View>
        </View>
      </DirectionBoundary>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', pointerEvents: 'box-none' },
  card: { borderRadius: radius.xl, padding: spacing.xl, gap: spacing.lg },
  text: { gap: spacing.xs },
  actions: { gap: spacing.xxs },
});
