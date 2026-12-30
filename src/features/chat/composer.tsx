import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, TextInput, View, type TextInputContentSizeChangeEvent } from 'react-native';

import { Button, IconButton, Text, useConfirm } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

import { MAX_MESSAGE_LENGTH } from './constants';
import { detectCardNumber } from './safety';

export interface ComposerProps {
  /** Called with the trimmed text. */
  onSend: (text: string) => void;
  /** Set when the other person is blocked: the input gives way to this notice. */
  blockedName?: string;
  onUnblock?: () => void;
  offline?: boolean;
  /** "Is typing" for the other person: true as the user types, false once the text is sent or cleared (the service throttles). */
  onTyping?: (isTyping: boolean) => void;
}

const MIN_HEIGHT = 48;
const MAX_HEIGHT = 140;
/** Show the character counter this close to the limit. */
const COUNTER_FROM = 100;

/** Multiline input with a send button. A message that looks like a card number asks first. */
export function Composer({ onSend, blockedName, onUnblock, offline, onTyping }: ComposerProps) {
  const { t } = useTranslation('chat');
  const theme = useTheme();
  const f = useFormat();
  const confirm = useConfirm();
  const [text, setText] = useState('');
  const [height, setHeight] = useState(MIN_HEIGHT);
  const trimmed = text.trim();

  if (blockedName != null) {
    return (
      <View style={styles.blocked}>
        <Text variant="callout" color="textSecondary" align="center">
          {t('composer.blocked', { name: blockedName })}
        </Text>
        {onUnblock ? <Button title={t('composer.unblock')} variant="secondary" onPress={onUnblock} /> : null}
      </View>
    );
  }

  const submit = async () => {
    if (!trimmed) return;
    if (detectCardNumber(trimmed)) {
      const sendAnyway = await confirm({
        title: t('card.title'),
        message: t('card.message'),
        confirmLabel: t('card.sendAnyway'),
        cancelLabel: t('card.edit'),
        destructive: true,
      });
      if (!sendAnyway) return;
    }
    onSend(trimmed);
    setText('');
    setHeight(MIN_HEIGHT);
    onTyping?.(false);
  };

  const changeText = (value: string) => {
    setText(value);
    onTyping?.(value.trim().length > 0);
  };

  const left = MAX_MESSAGE_LENGTH - text.length;

  return (
    <View style={styles.wrap}>
      {offline ? (
        <Text variant="caption" color="textSecondary" style={styles.offline}>
          {t('composer.offlineSend')}
        </Text>
      ) : null}
      <View style={styles.row}>
        <View style={[styles.field, { backgroundColor: theme.colors.surfaceAlt, height: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)) }]}>
          <TextInput
            value={text}
            onChangeText={changeText}
            placeholder={t('composer.placeholder')}
            placeholderTextColor={theme.colors.textTertiary}
            multiline
            maxLength={MAX_MESSAGE_LENGTH}
            accessibilityLabel={t('composer.placeholder')}
            selectionColor={theme.colors.primary}
            cursorColor={theme.colors.primary}
            maxFontSizeMultiplier={1.6}
            onContentSizeChange={(e: TextInputContentSizeChangeEvent) => setHeight(Math.ceil(e.nativeEvent.contentSize.height) + 2 * INPUT_PAD)}
            // Web: Enter sends, Shift+Enter adds a line (phones keep Enter as a new line).
            onKeyPress={
              Platform.OS === 'web'
                ? (e) => {
                    const native = e.nativeEvent as { key: string; shiftKey?: boolean };
                    if (native.key === 'Enter' && !native.shiftKey) {
                      e.preventDefault();
                      void submit();
                    }
                  }
                : undefined
            }
            style={[theme.textStyle('body'), styles.input, { color: theme.colors.text }]}
            testID="composer-input"
          />
        </View>
        <IconButton
          icon={{ name: 'send' }}
          variant="filled"
          size="lg"
          flipInRTL
          accessibilityLabel={t('composer.send')}
          disabled={!trimmed}
          onPress={() => void submit()}
          testID="composer-send"
        />
      </View>
      {left <= COUNTER_FROM ? (
        <Text variant="caption" color={left <= 0 ? 'danger' : 'textTertiary'} align="end" tabular>
          {t('composer.counter', { count: left, value: f.number(left) })}
        </Text>
      ) : null}
    </View>
  );
}

const INPUT_PAD = 11;

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs, paddingHorizontal: spacing.md },
  field: { flex: 1, borderRadius: radius.xl, paddingHorizontal: spacing.md, justifyContent: 'center' },
  input: { paddingVertical: INPUT_PAD, paddingHorizontal: 0, margin: 0, outlineWidth: 0, textAlign: 'auto' },
  offline: { paddingHorizontal: spacing.lg },
  blocked: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
});
