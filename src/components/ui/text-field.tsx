import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Platform,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useFormat } from '@/i18n/format';
import { forceLTR, useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

import { Icon } from './icon';
import { Text } from './text';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'value' | 'onChangeText'> {
  label?: string;
  value: string;
  onChangeText(text: string): void;
  placeholder?: string;
  /** Error message: red outline and text, replaces the hint. */
  error?: string | null;
  hint?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  maxLength?: number;
  /** Show "12/80" under the field (needs maxLength). */
  counter?: boolean;
  multiline?: boolean;
  /** `ltr` keeps phone numbers and codes left-to-right inside Arabic and Kurdish screens. */
  direction?: 'auto' | 'ltr';
  style?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  leading,
  trailing,
  maxLength,
  counter = false,
  multiline = false,
  direction = 'auto',
  style,
  inputStyle,
  onFocus,
  onBlur,
  editable = true,
  ...rest
}: TextFieldProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation('common');
  const [focused, setFocused] = useState(false);
  const ltr = direction === 'ltr';
  const borderColor = error ? theme.colors.danger : focused ? theme.colors.primary : 'transparent';
  const message = error || hint;

  return (
    <View style={[styles.container, style]}>
      {label ? (
        <Text variant="callout" weight="600" color="text" nativeID={rest.nativeID ? `${rest.nativeID}-label` : undefined}>
          {label}
        </Text>
      ) : null}
      <View
        {...(ltr ? forceLTR.props : {})}
        style={[
          styles.field,
          multiline && styles.multilineField,
          { backgroundColor: theme.colors.surfaceAlt, borderColor },
          !editable && styles.readOnly,
          ltr && forceLTR.style,
        ]}
      >
        {leading != null && <View style={styles.adornment}>{leading}</View>}
        <TextInput
          {...rest}
          {...(ltr && Platform.OS === 'web' ? { dir: 'ltr' } : {})}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textTertiary}
          maxLength={maxLength}
          multiline={multiline}
          editable={editable}
          accessibilityLabel={label ?? placeholder}
          accessibilityHint={message ?? undefined}
          aria-disabled={!editable}
          selectionColor={theme.colors.primary}
          cursorColor={theme.colors.primary}
          maxFontSizeMultiplier={1.6}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            theme.textStyle('body'),
            styles.input,
            multiline && styles.multilineInput,
            { color: theme.colors.text },
            ltr ? styles.ltrInput : styles.autoInput,
            inputStyle,
          ]}
        />
        {trailing != null && <View style={styles.adornment}>{trailing}</View>}
      </View>
      {(message || (counter && maxLength != null)) && (
        <View style={styles.footer}>
          {message ? (
            <View style={styles.message}>
              {error ? <Icon name="alert-circle" size={16} color="danger" /> : null}
              <Text variant="caption" color={error ? 'danger' : 'textSecondary'} style={styles.messageText} accessibilityLiveRegion={error ? 'polite' : 'none'}>
                {message}
              </Text>
            </View>
          ) : (
            <View style={styles.messageText} />
          )}
          {counter && maxLength != null && (
            <Text
              variant="caption"
              color={value.length >= maxLength ? 'danger' : 'textTertiary'}
              tabular
              accessibilityLabel={t('a11y.characters', { value: f.number(value.length), max: f.number(maxLength) })}
            >
              {`${f.number(value.length)}/${f.number(maxLength)}`}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  multilineField: { alignItems: 'flex-start', paddingVertical: spacing.xs },
  readOnly: { opacity: 0.6 },
  adornment: { justifyContent: 'center', alignItems: 'center', minHeight: 24 },
  input: {
    flex: 1,
    minHeight: 48,
    paddingVertical: 0,
    paddingHorizontal: 0,
    outlineWidth: 0,
    // Web: the wrapper border shows focus; the bare input must not draw its own ring or background.
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', backgroundColor: 'transparent' } as object) : null),
  },
  multilineInput: { minHeight: 104, paddingVertical: spacing.xs, textAlignVertical: 'top' },
  autoInput: { textAlign: 'start' },
  // Forced left-to-right content (phone numbers) aligns to the physical left like the digits read.
  ltrInput: { textAlign: 'left', writingDirection: 'ltr' },
  footer: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  message: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xxs },
  messageText: { flex: 1 },
});
