/**
 * What the root layout shows when the splash has to give up (SPLASH_TIMEOUT_MS) before the start-up
 * is done: the splash's own mark on the same background, so nothing jumps when the splash fades, and a
 * quiet spinner under it. If the start-up is still not done after SLOW_START_MS more, a plain message
 * and "Try again" (reloads the app) replace the spinner. Never an onboarding or app screen: those wait
 * until the session is known (see `useOnboardingDecided`).
 */
import { reloadAppAsync } from 'expo';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button, Text } from '@/components/ui';
import { APP_NAME } from '@/config/app';
import { useTheme } from '@/theme';
import { layout, spacing } from '@/theme/tokens';
import { logger } from '@/utils/logger';

const MARK = require('../../../assets/images/splash-icon.png') as number;
/** The native splash draws the mark at this size (app.config.ts, expo-splash-screen `imageWidth`). */
const MARK_SIZE = 96;
/** Time on the launch screen before offering to start again. */
export const SLOW_START_MS = 12_000;

/** True once `ms` have passed since the first render. */
export function useTimeout(ms: number): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(id);
  }, [ms]);
  return done;
}

function restart(): void {
  reloadAppAsync('Start-up retry').catch((error: unknown) => logger.warn('Could not reload the app', error));
}

export function LaunchScreen() {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const slow = useTimeout(SLOW_START_MS);

  return (
    <View style={[styles.fill, { backgroundColor: theme.colors.bg }]} testID="launch-screen">
      <Image source={MARK} style={styles.mark} accessible={false} />
      <View style={styles.below}>
        {slow ? (
          <Animated.View entering={FadeIn.duration(theme.motion.fadeMs)} style={styles.slow}>
            <Text variant="callout" color="textSecondary" align="center" accessibilityLiveRegion="polite">
              {t('launch.slow', { app: APP_NAME })}
            </Text>
            <Button title={t('actions.retry')} variant="secondary" size="md" onPress={restart} />
          </Animated.View>
        ) : (
          <ActivityIndicator color={theme.colors.textTertiary} accessibilityLabel={t('states.loading')} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  mark: { width: MARK_SIZE, height: MARK_SIZE },
  // Under the mark without moving it: the mark stays exactly where the splash drew it.
  below: {
    position: 'absolute',
    top: '50%',
    start: 0,
    end: 0,
    marginTop: MARK_SIZE / 2 + spacing.xl,
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  slow: { alignItems: 'center', gap: spacing.md, maxWidth: layout.maxContentWidth },
});
