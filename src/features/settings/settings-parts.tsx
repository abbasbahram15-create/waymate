/** Small building blocks shared by the settings, profile and safety screens. */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Card, Divider, Icon, Screen, ScreenHeader, Text } from '@/components/ui';
import { layout, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme';
import { haptic } from '@/utils/haptics';

export interface SettingsPageProps {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  trailing?: ReactNode;
  scroll?: boolean;
  testID?: string;
}

/** A pushed screen: Back + title, then scrolling content centred on wide screens. */
export function SettingsPage({ title, children, footer, trailing, scroll = true, testID }: SettingsPageProps) {
  return (
    <Screen
      scroll={scroll}
      header={<ScreenHeader back title={title} trailing={trailing} />}
      footer={footer}
      contentContainerStyle={styles.pageContent}
      testID={testID}
    >
      <View style={styles.page}>{children}</View>
    </Screen>
  );
}

/** A titled card holding rows, separated by hairlines. */
export function Group({ title, children, footnote }: { title?: string; children: ReactNode; footnote?: string }) {
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean) as ReactNode[];
  return (
    <View style={styles.group}>
      {title ? (
        <Text variant="callout" weight="700" color="textSecondary" style={styles.groupTitle} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <Card variant="elevated" padding="xxs" style={styles.groupCard}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 ? <Divider style={styles.divider} /> : null}
            {row}
          </View>
        ))}
      </Card>
      {footnote ? (
        <Text variant="caption" color="textSecondary" style={styles.groupTitle}>
          {footnote}
        </Text>
      ) : null}
    </View>
  );
}

export interface RadioRowProps {
  title: string;
  subtitle?: string;
  selected: boolean;
  onPress(): void;
  testID?: string;
}

/** One choice of a single-choice list. */
export function RadioRow({ title, subtitle, selected, onPress, testID }: RadioRowProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      testID={testID}
      style={({ pressed }) => [styles.radioRow, pressed && { backgroundColor: theme.colors.surfaceAlt }]}
    >
      <View style={styles.radioText}>
        <Text variant="body" weight="500">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="textSecondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={[styles.radio, { borderColor: selected ? theme.colors.primary : theme.colors.border, backgroundColor: selected ? theme.colors.primary : 'transparent' }]}>
        {selected ? <Icon name="checkmark" size={16} color="onPrimary" /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pageContent: { paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  page: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center', gap: spacing.xl },
  group: { gap: spacing.xs },
  groupTitle: { paddingHorizontal: spacing.xs },
  groupCard: { overflow: 'hidden' },
  divider: { marginHorizontal: spacing.md },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.md },
  radioText: { flex: 1, gap: 2 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
