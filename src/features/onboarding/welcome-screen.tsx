import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Button, Illustration, Text, type IllustrationName } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useSessionStore } from '@/stores/session-store';
import { useTheme } from '@/theme';
import { motion, radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { OnboardingFrame } from './onboarding-frame';

const SLIDES = [
  { key: 'slide1', art: 'navigate' },
  { key: 'slide2', art: 'community' },
  { key: 'slide3', art: 'rides' },
] as const satisfies readonly { key: string; art: IllustrationName }[];

export function WelcomeScreen() {
  const { t } = useTranslation('onboarding');
  const theme = useTheme();
  const f = useFormat();
  const reduceMotion = useReducedMotion();
  const markWelcomeSeen = useSessionStore((s) => s.markWelcomeSeen);
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const offset = useSharedValue(0);
  const dragStart = useSharedValue(0);
  // In a right-to-left layout the first slide sits on the right, so "next" moves the row to the right.
  const dir = theme.isRTL ? 1 : -1;
  const last = index === SLIDES.length - 1;

  const goTo = (next: number) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, next));
    setIndex(clamped);
    const target = clamped * width * dir;
    if (reduceMotion) offset.set(target);
    else offset.set(withSpring(target, motion.spring));
  };

  const finish = () => {
    markWelcomeSeen();
    router.replace('/phone');
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w === width) return;
    setWidth(w);
    offset.set(index * w * dir);
  };

  const settle = (progress: number, velocity: number) => {
    const forward = progress > width * 0.2 || velocity > 600;
    const backward = progress < -width * 0.2 || velocity < -600;
    haptic('selection');
    goTo(index + (forward ? 1 : backward ? -1 : 0));
  };

  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-24, 24],
    onActivate: () => {
      'worklet';
      dragStart.set(offset.get());
    },
    onUpdate: (e) => {
      'worklet';
      offset.set(dragStart.get() + e.translationX);
    },
    onDeactivate: (e) => {
      'worklet';
      // Dragging against the reading direction moves forward: progress is positive for "next".
      scheduleOnRN(settle, e.translationX * dir, e.velocityX * dir);
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));

  return (
    <OnboardingFrame
      testID="welcome-screen"
      back={false}
      trailing={!last ? <Button title={t('welcome.skip')} variant="ghost" size="sm" onPress={finish} testID="welcome-skip" /> : undefined}
      scroll={false}
      footer={
        <View style={styles.footer}>
          <View style={styles.dots} accessibilityRole="adjustable" accessibilityLabel={t('welcome.page', { current: f.number(index + 1), total: f.number(SLIDES.length) })}>
            {SLIDES.map((slide, i) => (
              <View
                key={slide.key}
                style={[styles.dot, { width: i === index ? 24 : 8, backgroundColor: i === index ? theme.colors.primary : theme.colors.border }]}
              />
            ))}
          </View>
          <Button
            title={last ? t('welcome.start') : t('welcome.next')}
            onPress={() => (last ? finish() : goTo(index + 1))}
            size="lg"
            fullWidth
            testID="welcome-next"
          />
        </View>
      }
    >
      <GestureDetector gesture={pan}>
        <View style={styles.viewport} onLayout={onLayout}>
          <Animated.View style={[styles.row, { width: width * SLIDES.length }, rowStyle]}>
            {SLIDES.map((slide, i) => (
              <View
                key={slide.key}
                style={[styles.slide, { width }]}
                aria-hidden={i !== index}
                importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}
                testID={`welcome-${slide.key}`}
              >
                <Illustration name={slide.art} size={248} />
                <Text variant="title" align="center" accessibilityRole="header">
                  {t(`welcome.${slide.key}.title`)}
                </Text>
                <Text variant="body" color="textSecondary" align="center" style={styles.body}>
                  {t(`welcome.${slide.key}.body`)}
                </Text>
              </View>
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: 'hidden', minHeight: 420 },
  row: { flex: 1, flexDirection: 'row' },
  slide: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xs },
  body: { maxWidth: 340 },
  footer: { gap: spacing.lg },
  dots: { flexDirection: 'row', alignSelf: 'center', gap: spacing.xs },
  dot: { height: 8, borderRadius: radius.pill },
});
