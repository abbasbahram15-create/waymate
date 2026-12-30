/**
 * Six one-digit boxes backed by ONE hidden text input: paste, SMS/WhatsApp autofill, Arabic-Indic digits and
 * backspace all just work. `onComplete` fires when the last digit arrives. The boxes always read left to right.
 */
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { forceLTR, useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { onlyDigits } from '@/utils/digits';
import { haptic } from '@/utils/haptics';

import { noWebOutline } from './web-style';

export const CODE_LENGTH = 6;

export interface CodeInputProps {
  length?: number;
  value: string;
  onChange(value: string): void;
  onComplete(code: string): void;
  /** Shown as a red outline; a change from none to some also shakes the boxes. */
  error?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function CodeInput({
  length = CODE_LENGTH,
  value,
  onChange,
  onComplete,
  error = false,
  disabled = false,
  autoFocus = true,
  accessibilityLabel,
  testID = 'code-input',
}: CodeInputProps) {
  const theme = useTheme();
  const f = useFormat();
  const inputRef = useRef<TextInputInstance>(null);
  const reduceMotion = useReducedMotion();
  const shake = useSharedValue(0);

  useEffect(() => {
    if (!error || reduceMotion) return;
    shake.set(withSequence(withTiming(-10, { duration: 50 }), withTiming(10, { duration: 80 }), withTiming(-8, { duration: 80 }), withTiming(6, { duration: 70 }), withTiming(0, { duration: 50 })));
    haptic('error');
  }, [error, reduceMotion, shake]);

  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  const handleChange = (text: string) => {
    const digits = onlyDigits(text).slice(0, length);
    onChange(digits);
    if (digits.length === length) onComplete(digits);
  };

  const active = Math.min(value.length, length - 1);

  return (
    <View style={styles.wrap}>
      <Animated.View {...forceLTR.props} style={[styles.row, forceLTR.style, shakeStyle]}>
        {Array.from({ length }, (_, i) => {
          const digit = value[i];
          const focused = !disabled && i === active;
          const border = error ? theme.colors.danger : focused ? theme.colors.primary : digit ? theme.colors.border : 'transparent';
          return (
            <Pressable
              key={i}
              onPress={() => inputRef.current?.focus()}
              accessible={false}
              importantForAccessibility="no"
              style={[styles.box, { backgroundColor: theme.colors.surfaceAlt, borderColor: border }]}
            >
              <Text variant="title" weight="700" align="center" tabular style={styles.digit}>
                {digit ? f.digits(digit) : ''}
              </Text>
            </Pressable>
          );
        })}
      </Animated.View>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={handleChange}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={length * 3}
        autoFocus={autoFocus}
        editable={!disabled}
        caretHidden
        selectionColor="transparent"
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        style={[styles.hidden, noWebOutline]}
      />
    </View>
  );
}

const BOX_WIDTH = 48;
const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  row: { flexDirection: 'row', gap: spacing.xs, justifyContent: 'center' },
  box: {
    width: BOX_WIDTH,
    height: 60,
    borderRadius: radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { width: BOX_WIDTH },
  // Covers the boxes (taps focus it, long-press pastes) but shows nothing.
  hidden: { ...StyleSheet.absoluteFill, opacity: 0.02, fontSize: 28, borderWidth: 0 },
});
