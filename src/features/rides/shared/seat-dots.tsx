import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { useFormat } from "@/i18n/format";
import { useTheme } from "@/theme";

/** One dot per seat: filled = taken, ring = free. The row reads "2 seats left" to screen readers. */
export function SeatDots({ total, booked }: { total: number; booked: number }) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation("rides");
  const left = Math.max(0, total - booked);
  const label =
    left === 0
      ? t("card.full")
      : t("card.seatsLeft", { count: left, n: f.number(left) });
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={styles.row}
    >
      {Array.from({ length: Math.max(0, total) }, (_, i) => {
        const taken = i < booked;
        return (
          <View
            key={i}
            style={[
              styles.dot,
              taken
                ? {
                    backgroundColor: theme.colors.textTertiary,
                    borderColor: theme.colors.textTertiary,
                  }
                : {
                    backgroundColor: theme.colors.successSoft,
                    borderColor: theme.colors.success,
                  },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
});
