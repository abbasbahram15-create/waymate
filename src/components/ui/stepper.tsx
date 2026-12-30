import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { IconButton } from './icon-button';
import { HANDLES_KEYS, valueAfterMove, valueMoveForKey, webKeyDown } from './keyboard';
import { Text } from './text';

export interface StepperProps {
  value: number;
  min: number;
  max: number;
  onChange(value: number): void;
  label?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * − value + with 48 pt buttons. Screen readers get one adjustable control (swipe up/down on iOS and
 * Android). On web the value is a spin button and the group's one Tab stop: the arrow keys, Page Up/Down,
 * Home and End change it, while the − and + buttons stay for the pointer.
 */
export function Stepper({ value, min, max, onChange, label, testID, style }: StepperProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation('common');
  const set = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped === value) return;
    haptic('selection');
    onChange(clamped);
  };

  return (
    <View style={[styles.row, style]} testID={testID}>
      {label ? (
        <Text variant="body" weight="500" style={styles.label} numberOfLines={2}>
          {label}
        </Text>
      ) : null}
      <View style={styles.controls}>
        <IconButton
          icon={{ name: 'remove' }}
          variant="tonal"
          onPress={() => set(value - 1)}
          disabled={value <= min}
          accessibilityLabel={t('actions.decrease')}
          tabIndex={HANDLES_KEYS ? -1 : undefined}
        />
        <View
          accessible
          accessibilityRole="adjustable"
          role={HANDLES_KEYS ? 'spinbutton' : undefined}
          accessibilityLabel={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={f.number(value)}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
          tabIndex={HANDLES_KEYS ? 0 : undefined}
          onKeyDown={webKeyDown((key) => {
            const move = valueMoveForKey(key, theme.isRTL);
            if (!move) return false;
            set(valueAfterMove(move, value, min, max));
            return true;
          })}
          style={styles.value}
        >
          <Text variant="headline" align="center" tabular>
            {f.number(value)}
          </Text>
        </View>
        <IconButton
          icon={{ name: 'add' }}
          variant="tonal"
          onPress={() => set(value + 1)}
          disabled={value >= max}
          accessibilityLabel={t('actions.increase')}
          tabIndex={HANDLES_KEYS ? -1 : undefined}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { flex: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  value: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
});
