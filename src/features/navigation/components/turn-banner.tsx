import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, cancelAnimation } from 'react-native-reanimated';

import { FloatingPanel, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { Lane } from '@/services/types';
import { useTheme } from '@/theme';
import { layout, radius, spacing } from '@/theme/tokens';

import type { ManeuverIconSpec } from '../engine/maneuvers';
import { LaneGuidance } from './lane-guidance';
import { ManeuverIcon } from './maneuver-icon';

export interface ThenManeuver extends ManeuverIconSpec {
  /** Spoken (screen reader) text of the maneuver after the next one. */
  instruction: string;
}

export interface TurnBannerProps {
  icon: ManeuverIconSpec;
  distanceM: number;
  /** The road to turn onto (large, one or two lines). */
  road: string;
  /** Full sentence, for screen readers. */
  instruction: string;
  then?: ThenManeuver | null;
  lanes?: readonly Lane[];
  /** Under 100 m: the banner pulses softly. */
  pulse: boolean;
  /** Content below the banner (reroute notice). */
  below?: React.ReactNode;
}

/** The big lapis card at the top of the navigation screen: arrow, distance, street, Then chip, lanes. */
export function TurnBanner({ icon, distanceM, road, instruction, then, lanes, pulse, below }: TurnBannerProps) {
  const { t } = useTranslation('drive');
  const f = useFormat();
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!pulse || reduceMotion) {
      cancelAnimation(scale);
      scale.set(withTiming(1, { duration: 150 }));
      return;
    }
    scale.set(withRepeat(withTiming(1.025, { duration: 450, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(scale);
  }, [pulse, reduceMotion, scale]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const distance = f.distance(distanceM);
  return (
    <FloatingPanel position="top" style={[styles.panel, { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary }]} testID="turn-banner">
      <Animated.View style={animated}>
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={t('navigate.next', { distance, instruction })}
          accessibilityLiveRegion="polite"
          style={styles.main}
        >
          <ManeuverIcon icon={icon.icon} exit={icon.exit} size={72} />
          <View style={styles.text}>
            <Text variant="navNumber" weight="800" color="onPrimary" tabular numberOfLines={1} adjustsFontSizeToFit testID="turn-distance">
              {distance}
            </Text>
            {road ? (
              <Text variant="headline" weight="600" color="onPrimary" numberOfLines={2} style={styles.road}>
                {road}
              </Text>
            ) : null}
          </View>
        </View>
        {lanes && lanes.length > 0 ? <LaneGuidance lanes={lanes} /> : null}
        {then ? (
          <View style={styles.thenChip} accessible accessibilityLabel={t('navigate.thenA11y', { instruction: then.instruction })} testID="then-chip">
            <Text variant="callout" weight="700" color="onPrimary">
              {t('navigate.then')}
            </Text>
            <ManeuverIcon icon={then.icon} exit={then.exit} size={28} />
          </View>
        ) : null}
      </Animated.View>
      {below ? <View style={styles.below}>{below}</View> : null}
    </FloatingPanel>
  );
}

const styles = StyleSheet.create({
  panel: { padding: spacing.md, borderWidth: 0, gap: spacing.xs, maxWidth: layout.maxContentWidth },
  main: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, gap: 2 },
  road: { opacity: 0.95 },
  thenChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  below: { marginTop: spacing.xs },
});
