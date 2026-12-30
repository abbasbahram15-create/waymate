/** Small pieces shared by the rider detail screens (driver profile, trip, booking, booking status). */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import {
  Button,
  ErrorState,
  Skeleton,
  Text,
  type ButtonProps,
} from "@/components/ui";
import { spacing } from "@/theme/tokens";

export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text variant="headline" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function DetailSkeleton() {
  return (
    <View
      style={styles.skeleton}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.row}>
        <Skeleton width={72} height={72} radius={36} />
        <View style={styles.fill}>
          <Skeleton width="60%" height={24} />
          <Skeleton width="40%" height={16} />
        </View>
      </View>
      <Skeleton height={88} radius={16} />
      <Skeleton height={140} radius={16} />
      <Skeleton height={64} radius={16} />
    </View>
  );
}

export function DetailError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return <ErrorState error={error} onRetry={onRetry} />;
}

/** Two actions side by side in a sticky footer (secondary first). */
/** `stacked` puts the primary button on its own full-width row above the secondary one (long labels in ar/ckb). */
export function FooterActions({
  secondary,
  primary,
  stacked = false,
}: {
  secondary?: ButtonProps;
  primary: ButtonProps;
  stacked?: boolean;
}) {
  if (stacked) {
    return (
      <View style={styles.footerStack}>
        <Button {...primary} fullWidth />
        {secondary && (
          <Button
            {...secondary}
            variant={secondary.variant ?? "secondary"}
            size="md"
            fullWidth
          />
        )}
      </View>
    );
  }
  return (
    <View style={styles.footer}>
      {secondary && (
        <Button
          {...secondary}
          variant={secondary.variant ?? "secondary"}
          fullWidth
          style={styles.footerSecondary}
        />
      )}
      <Button {...primary} fullWidth style={styles.footerPrimary} />
    </View>
  );
}

export function StatTile({ value, label }: { value: string; label: string }) {
  return (
    <View
      style={styles.stat}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text variant="headline" align="center" tabular>
        {value}
      </Text>
      <Text
        variant="caption"
        color="textSecondary"
        align="center"
        numberOfLines={2}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  skeleton: { gap: spacing.md, paddingTop: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  fill: { flex: 1, gap: spacing.xs },
  footer: { flexDirection: "row", gap: spacing.sm },
  footerStack: { gap: spacing.xs },
  footerSecondary: { flex: 1 },
  footerPrimary: { flex: 1.4 },
  stat: { flex: 1, gap: 2, paddingVertical: spacing.xs },
});
