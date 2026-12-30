import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Icon, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import type { Vehicle } from "@/services/types";
import { useTheme } from "@/theme";
import { carColors } from "@/theme/tokens";

import { colorName } from "./vehicle";

/**
 * "● Kia Cerato · White · snowflake". With `showPlate`, a second line shows the plate: the full one when the backend
 * sent it (confirmed bookings, or the driver themself), else the masked one.
 */
export function CarLine({
  vehicle,
  showPlate = false,
}: {
  vehicle: Vehicle;
  showPlate?: boolean;
}) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation("rides");
  const key = vehicle.color.trim().toLowerCase();
  const swatch =
    vehicle.colorHex ??
    (key in carColors
      ? carColors[key as keyof typeof carColors]
      : theme.colors.border);
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View
          style={[
            styles.swatch,
            { backgroundColor: swatch, borderColor: theme.colors.border },
          ]}
        />
        <Text
          variant="callout"
          weight="600"
          numberOfLines={1}
          style={styles.name}
        >
          {`${vehicle.make} ${vehicle.model}`}
        </Text>
        <Text variant="callout" color="textSecondary" numberOfLines={1}>
          {colorName(vehicle.color, f.language)}
        </Text>
        <Icon
          name={vehicle.hasAirConditioning ? "snow" : "snow-outline"}
          size={15}
          color={
            vehicle.hasAirConditioning
              ? theme.colors.primary
              : theme.colors.textTertiary
          }
          accessibilityLabel={
            vehicle.hasAirConditioning ? t("car.ac") : t("car.noAc")
          }
        />
      </View>
      {showPlate && (
        <Text variant="caption" color="textSecondary" tabular>
          {`${t("car.plate")}: ${f.plate(vehicle.plate ?? vehicle.plateMasked)}`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1 },
  name: { flexShrink: 1 },
});
