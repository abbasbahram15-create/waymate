import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Banner, Button, Card, Chip, Icon, Text } from "@/components/ui";
import { useCurrentPosition } from "@/services/location";
import { useReverseGeocode } from "@/services/queries";
import type { BaseKind, LatLng } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

import { BasePinMap } from "./base-pin-map";
import type { StepProps } from "./step-car";

export function StepBases({ state, update, showErrors }: StepProps) {
  const { t } = useTranslation("rides");
  const theme = useTheme();
  const fix = useCurrentPosition();
  const [kind, setKind] = useState<BaseKind>("home");
  const point = kind === "home" ? state.home : state.work;
  const set = (p: LatLng | null) =>
    update(kind === "home" ? { home: p } : { work: p });
  const area = useReverseGeocode(point);
  const homeMissing = showErrors && !state.home;

  return (
    <View style={styles.wrap}>
      <Text variant="body" color="textSecondary">
        {t("driver.setup.bases.intro")}
      </Text>

      <View style={styles.chips}>
        <Chip
          label={t("driver.setup.bases.home")}
          icon={{ name: "home-outline" }}
          selected={kind === "home"}
          onPress={() => setKind("home")}
          tone={state.home ? "success" : undefined}
          testID="setup-base-home"
        />
        <Chip
          label={`${t("driver.setup.bases.work")} (${t("driver.setup.bases.optional")})`}
          icon={{ name: "briefcase-outline" }}
          selected={kind === "work"}
          onPress={() => setKind("work")}
          tone={state.work ? "success" : undefined}
          testID="setup-base-work"
        />
      </View>

      <BasePinMap
        kind={kind}
        point={point}
        fallback={fix.coords}
        onPick={set}
      />
      <View style={styles.row}>
        <Icon
          name="information-circle-outline"
          size={18}
          color={theme.colors.textSecondary}
        />
        <Text variant="caption" color="textSecondary" style={styles.rowText}>
          {t("driver.setup.bases.pinHint")}
        </Text>
      </View>

      <View style={styles.actions}>
        <Button
          title={t("driver.setup.bases.useMyLocation")}
          icon={{ name: "locate-outline" }}
          variant="secondary"
          size="md"
          onPress={() => set(fix.coords)}
          testID="setup-use-location"
        />
        {kind === "work" && state.work && (
          <Button
            title={t("driver.setup.bases.removeWork")}
            variant="ghost"
            size="md"
            onPress={() => set(null)}
          />
        )}
      </View>

      {point && area.data && (
        <Text variant="callout" weight="600">
          {t("driver.setup.bases.placeName", { area: area.data.name })}
        </Text>
      )}
      {homeMissing && (
        <Banner tone="danger" message={t("driver.setup.bases.errors.home")} />
      )}

      <Card variant="filled" padding="md">
        <View style={styles.privacy}>
          <Icon
            name="lock-closed-outline"
            size={20}
            color={theme.colors.primary}
          />
          <View style={styles.rowText}>
            <Text variant="bodyStrong">
              {t("driver.setup.bases.privacyTitle")}
            </Text>
            <Text variant="callout" color="textSecondary">
              {t("driver.setup.bases.privacyBody")}
            </Text>
          </View>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  rowText: { flex: 1, gap: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  privacy: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
});
