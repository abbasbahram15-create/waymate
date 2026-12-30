import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Illustration, type IllustrationName } from '@/components/illustrations/illustration';
import { spacing } from '@/theme/tokens';

import { Button } from './button';
import { Text } from './text';

export interface EmptyStateProps {
  illustration?: IllustrationName;
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
  /** Illustration size (default 144). */
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/** Small illustration, a short title, one sentence and at most one action (SPEC §6.6). */
export function EmptyState({ illustration, title, message, action, size = 144, style }: EmptyStateProps) {
  return (
    <View style={[styles.container, style]}>
      {illustration && <Illustration name={illustration} size={size} />}
      <View style={styles.text}>
        <Text variant="headline" align="center" accessibilityRole="header">
          {title}
        </Text>
        {message ? (
          <Text variant="body" color="textSecondary" align="center">
            {message}
          </Text>
        ) : null}
      </View>
      {action && <Button title={action.label} onPress={action.onPress} size="md" style={styles.action} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    gap: spacing.md,
  },
  text: { gap: spacing.xs, maxWidth: 340, alignItems: 'center' },
  action: { alignSelf: 'center', marginTop: spacing.xxs },
});
