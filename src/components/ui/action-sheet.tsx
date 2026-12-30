import { createContext, use, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Button } from './button';
import { Icon, type IconSpec } from './icon';
import { Sheet } from './sheet';
import { Text } from './text';

export interface ActionSheetOption {
  label: string;
  icon?: IconSpec;
  destructive?: boolean;
  onPress: () => void;
}

export interface ActionSheetOptions {
  title?: string;
  message?: string;
  options: ActionSheetOption[];
  /** Defaults to "Cancel". */
  cancelLabel?: string;
}

export interface ActionSheetApi {
  show(options: ActionSheetOptions): void;
}

const ActionSheetContext = createContext<ActionSheetApi | null>(null);

/** `useActionSheet().show({ title, options: [{ label, icon, onPress }] })`. The choice runs after the sheet closes. */
export function useActionSheet(): ActionSheetApi {
  const api = use(ActionSheetContext);
  if (!api) throw new Error('useActionSheet must be used inside <DialogProvider>');
  return api;
}

interface ActionSheetRequest {
  id: number;
  options: ActionSheetOptions;
}

export function ActionSheetProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ActionSheetRequest | null>(null);
  const [visible, setVisible] = useState(false);
  const chosen = useRef<(() => void) | null>(null);
  const nextId = useRef(0);

  const api: ActionSheetApi = {
    show(options) {
      chosen.current = null;
      nextId.current += 1;
      setRequest({ id: nextId.current, options });
      setVisible(true);
    },
  };

  const close = (action: (() => void) | null) => {
    chosen.current = action;
    setVisible(false);
  };

  return (
    <ActionSheetContext value={api}>
      {children}
      {request && (
        <ActionSheetView
          key={request.id}
          options={request.options}
          visible={visible}
          onChoose={close}
          onDismissed={() => {
            const action = chosen.current;
            chosen.current = null;
            setRequest(null);
            // Run after the sheet is gone so the action may open another sheet or dialog.
            action?.();
          }}
        />
      )}
    </ActionSheetContext>
  );
}

function ActionSheetView({
  options,
  visible,
  onChoose,
  onDismissed,
}: {
  options: ActionSheetOptions;
  visible: boolean;
  onChoose: (action: (() => void) | null) => void;
  onDismissed: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation('common');

  return (
    <Sheet
      visible={visible}
      onClose={() => onChoose(null)}
      onDismissed={onDismissed}
      title={options.title}
      footer={<Button title={options.cancelLabel ?? t('actions.cancel')} variant="tertiary" onPress={() => onChoose(null)} fullWidth />}
    >
      {options.message ? (
        <Text variant="body" color="textSecondary">
          {options.message}
        </Text>
      ) : null}
      <View style={[styles.group, { backgroundColor: theme.colors.surfaceAlt }]}>
        {options.options.map((option, i) => {
          const color = option.destructive ? theme.colors.danger : theme.colors.text;
          return (
            <Pressable
              key={`${i}-${option.label}`}
              onPress={() => {
                haptic(option.destructive ? 'medium' : 'selection');
                onChoose(option.onPress);
              }}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              style={({ pressed }) => [
                styles.option,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
                pressed && { backgroundColor: theme.colors.border },
              ]}
            >
              {option.icon && <Icon {...option.icon} size={22} color={color} />}
              <Text variant="body" weight="600" style={[styles.label, { color }]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: radius.lg, overflow: 'hidden' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
  },
  label: { flex: 1 },
});
