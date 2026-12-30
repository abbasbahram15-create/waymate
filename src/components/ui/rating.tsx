import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';
import { radius } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Icon } from './icon';
import { HANDLES_KEYS, valueAfterMove, valueMoveForKey, webKeyDown } from './keyboard';
import { Text } from './text';

const MAX = 5;

export interface RatingProps {
  /** Average stars (1–5), or null when nobody has rated yet. */
  value: number | null;
  count?: number;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

/** Compact "★ 4.8 (120)". With no ratings it says "New". */
export function Rating({ value, count, size = 'md', style }: RatingProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation('common');
  const small = size === 'sm';
  const label =
    value == null
      ? t('a11y.noRating')
      : [t('a11y.rating', { value: f.number(value, { maximumFractionDigits: 1 }), max: f.number(MAX) }), count != null ? t('a11y.ratingCount', { count, total: f.number(count) }) : null]
          .filter(Boolean)
          .join(', ');

  return (
    <View style={[styles.row, { gap: small ? 3 : 4 }, style]} accessible accessibilityRole="text" accessibilityLabel={label}>
      <Icon name={value == null ? 'star-outline' : 'star'} size={small ? 14 : 16} color={theme.colors.accent} />
      {value == null ? (
        <Text variant={small ? 'caption' : 'callout'} weight="600" color="textSecondary">
          {t('states.new')}
        </Text>
      ) : (
        <>
          <Text variant={small ? 'caption' : 'callout'} weight="700" tabular>
            {f.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
          </Text>
          {count != null && (
            <Text variant={small ? 'caption' : 'callout'} color="textSecondary" tabular>
              {`(${f.number(count)})`}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

export interface RatingInputProps {
  /** Stars picked, 1–5; 0 while nothing is picked yet. */
  value: number;
  onChange(value: number): void;
  /** What screen readers call the control; defaults to "Your rating". They read the value as "4 stars". */
  accessibilityLabel?: string;
  /** Star size (touch target is at least 48). */
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Five large stars. Screen readers get one adjustable control (swipe up/down on iOS and Android). On web
 * the row is a slider and one Tab stop: the arrow keys (following the screen), Page Up/Down, Home and End
 * change the rating.
 */
export function RatingInput({ value, onChange, accessibilityLabel, size = 36, style }: RatingInputProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation('common');
  const set = (next: number) => {
    const clamped = Math.min(MAX, Math.max(1, next));
    if (clamped === value) return;
    haptic('selection');
    onChange(clamped);
  };

  return (
    <View
      style={[styles.input, style]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel ?? t('a11y.yourRating')}
      // 0 is "not rated yet"; picking always gives 1–5.
      aria-valuemin={0}
      aria-valuemax={MAX}
      aria-valuenow={value}
      aria-valuetext={t('a11y.stars', { count: value, value: f.number(value) })}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      tabIndex={HANDLES_KEYS ? 0 : undefined}
      onKeyDown={webKeyDown((key) => {
        const move = valueMoveForKey(key, theme.isRTL);
        if (!move) return false;
        set(valueAfterMove(move, value, 1, MAX));
        return true;
      })}
    >
      {Array.from({ length: MAX }, (_, i) => {
        const star = i + 1;
        const filled = star <= value;
        return (
          <Pressable
            key={star}
            onPress={() => set(star)}
            hitSlop={4}
            style={styles.star}
            accessible={false}
            importantForAccessibility="no"
            // Web: the row is the Tab stop, not each star.
            tabIndex={HANDLES_KEYS ? -1 : undefined}
          >
            <Icon name={filled ? 'star' : 'star-outline'} size={size} color={filled ? theme.colors.accent : theme.colors.textTertiary} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  // Hugs the stars, so the web focus ring does too.
  input: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: radius.md },
  star: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
