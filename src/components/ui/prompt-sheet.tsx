import { createContext, use, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Button } from './button';
import { Icon } from './icon';
import { HANDLES_KEYS, indexAfterMove, isSpaceKey, listMoveForKey, webKeyDown } from './keyboard';
import { RovingPressable, useRovingFocus } from './roving-focus';
import { Sheet } from './sheet';
import { Text } from './text';
import { TextField } from './text-field';

export interface PromptOptions {
  title: string;
  message?: string;
  placeholder?: string;
  maxLength?: number;
  confirmLabel: string;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  /** Ready-made answers (e.g. cancellation reasons). */
  choices?: string[];
  /** With choices: also offer "Other" + free text (default true). */
  allowOther?: boolean;
  initialValue?: string;
}

export type PromptFn = (options: PromptOptions) => Promise<string | null>;

const PromptContext = createContext<PromptFn | null>(null);

/** `const reason = await prompt({ title, choices, confirmLabel })` → the choice/text, or null if dismissed. */
export function usePrompt(): PromptFn {
  const prompt = use(PromptContext);
  if (!prompt) throw new Error('usePrompt must be used inside <DialogProvider>');
  return prompt;
}

interface PromptRequest {
  id: number;
  options: PromptOptions;
}

export function PromptProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PromptRequest | null>(null);
  const [visible, setVisible] = useState(false);
  const pending = useRef<((value: string | null) => void) | null>(null);
  const nextId = useRef(0);

  const prompt: PromptFn = (options) =>
    new Promise<string | null>((resolve) => {
      pending.current?.(null);
      pending.current = resolve;
      nextId.current += 1;
      setRequest({ id: nextId.current, options });
      setVisible(true);
    });

  const answer = (value: string | null) => {
    pending.current?.(value);
    pending.current = null;
    setVisible(false);
  };

  return (
    <PromptContext value={prompt}>
      {children}
      {request && (
        <PromptSheet
          key={request.id}
          options={request.options}
          visible={visible}
          onAnswer={answer}
          onDismissed={() => {
            if (!pending.current) setRequest(null);
          }}
        />
      )}
    </PromptContext>
  );
}

const OTHER = -1;

function PromptSheet({
  options,
  visible,
  onAnswer,
  onDismissed,
}: {
  options: PromptOptions;
  visible: boolean;
  onAnswer: (value: string | null) => void;
  onDismissed: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const choices = options.choices ?? [];
  const hasChoices = choices.length > 0;
  const allowOther = !hasChoices || options.allowOther !== false;
  const [selected, setSelected] = useState<number | null>(hasChoices ? null : OTHER);
  const [text, setText] = useState(options.initialValue ?? '');

  const typing = selected === OTHER;
  const answer = typing ? text.trim() : selected != null ? choices[selected] : '';
  const canSubmit = answer.length > 0;

  // The radio buttons in order: the choices, then "Other". Web keyboard: the checked one (else the
  // first) is the group's one Tab stop; the arrow keys, Home and End check and focus another, Space
  // checks the focused one.
  const order = hasChoices ? [...choices.map((_, i) => i), ...(allowOther ? [OTHER] : [])] : [];
  const tabStop = Math.max(0, selected == null ? -1 : order.indexOf(selected));
  const { moveFocus, focusRequestFor } = useRovingFocus();
  // Picking "Other" by touch focuses its text field at once; by keyboard the focus stays on the radio
  // buttons (the arrow keys keep working), and Tab moves on to the field.
  const [focusOtherField, setFocusOtherField] = useState(true);

  const check = (position: number, byKeyboard: boolean) => {
    const index = order[position];
    if (index === undefined) return;
    if (byKeyboard) moveFocus(position);
    setFocusOtherField(!byKeyboard);
    if (index === selected) return;
    haptic('selection');
    setSelected(index);
  };

  const radioRow = (index: number, position: number) => {
    const isSelected = selected === index;
    const label = index === OTHER ? t('dialog.other') : (choices[index] ?? '');
    return (
      <RovingPressable
        key={`${index}-${label}`}
        focusRequest={focusRequestFor(position)}
        onPress={() => check(position, false)}
        onKeyDown={webKeyDown((key) => {
          if (isSpaceKey(key)) {
            check(position, true);
            return true;
          }
          const move = listMoveForKey(key, theme.isRTL, 'both');
          if (!move) return false;
          check(indexAfterMove(move, position, order.length), true);
          return true;
        })}
        accessibilityRole="radio"
        accessibilityLabel={label}
        aria-checked={isSelected}
        tabIndex={HANDLES_KEYS ? (position === tabStop ? 0 : -1) : undefined}
        style={({ pressed }) => [
          styles.choice,
          {
            borderColor: isSelected ? theme.colors.primary : theme.colors.border,
            backgroundColor: isSelected ? theme.colors.primarySoft : pressed ? theme.colors.surfaceAlt : theme.colors.surface,
          },
        ]}
      >
        <Icon name={isSelected ? 'radio-button-on' : 'radio-button-off'} size={22} color={isSelected ? 'primary' : 'textTertiary'} />
        <Text variant="body" weight={isSelected ? '600' : '500'} style={styles.choiceLabel}>
          {label}
        </Text>
      </RovingPressable>
    );
  };

  return (
    <Sheet
      visible={visible}
      onClose={() => onAnswer(null)}
      onDismissed={onDismissed}
      title={options.title}
      footer={
        <>
          <Button title={options.confirmLabel} onPress={() => onAnswer(answer)} disabled={!canSubmit} fullWidth />
          <Button title={options.cancelLabel ?? t('actions.cancel')} variant="ghost" onPress={() => onAnswer(null)} fullWidth />
        </>
      }
    >
      {options.message ? (
        <Text variant="body" color="textSecondary">
          {options.message}
        </Text>
      ) : null}
      {hasChoices && (
        <View accessibilityRole="radiogroup" accessibilityLabel={options.title} style={styles.choices}>
          {order.map(radioRow)}
        </View>
      )}
      {typing && (
        <TextField
          value={text}
          onChangeText={setText}
          placeholder={options.placeholder ?? t('dialog.otherPlaceholder')}
          maxLength={options.maxLength}
          counter={options.maxLength != null}
          multiline
          autoFocus={hasChoices && focusOtherField}
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  choices: { gap: spacing.xs },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  choiceLabel: { flex: 1 },
});
