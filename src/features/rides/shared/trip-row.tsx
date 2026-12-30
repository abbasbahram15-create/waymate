import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Icon, PressableScale, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import type { Trip } from "@/services/types";
import { useTheme } from "@/theme";

import { SeatDots } from "./seat-dots";

export interface TripRowProps {
  trip: Trip;
  onPress?: () => void;
  /** Seat dots and "2 seats left" under the route (default true). */
  showSeats?: boolean;
  /** Drop the day under the time when the list is already grouped by day. */
  hideDay?: boolean;
}

/** "07:30 · Tomorrow" on the left, "Karrada → Mansour" and the free seats on the right. */
export function TripRow({
  trip,
  onPress,
  showSeats = true,
  hideDay = false,
}: TripRowProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation("rides");
  const left = Math.max(0, trip.seatsTotal - trip.seatsBooked);
  const seatsText =
    left === 0
      ? t("card.full")
      : t("card.seatsLeft", { count: left, n: f.number(left) });
  const day = f.dayLabel(trip.date);
  const label = t("trip.a11y", {
    day,
    time: f.tripTime(trip.departureTime),
    route: t("trip.route", { from: trip.from.label, to: trip.to.label }),
    seats: seatsText,
  });

  const body = (
    <View
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surfaceAlt,
          borderRadius: theme.radius.md,
        },
      ]}
    >
      <View style={styles.time}>
        <Text variant="bodyStrong" tabular>
          {f.tripTime(trip.departureTime)}
        </Text>
        {!hideDay && (
          <Text variant="caption" color="textSecondary" numberOfLines={1}>
            {day}
          </Text>
        )}
      </View>
      <View style={[styles.rail, { backgroundColor: theme.colors.border }]} />
      <View style={styles.main}>
        <View style={styles.place}>
          <View
            style={[styles.dot, { backgroundColor: theme.colors.primary }]}
          />
          <Text
            variant="callout"
            weight="600"
            numberOfLines={1}
            style={styles.placeText}
          >
            {trip.from.label}
          </Text>
        </View>
        <View style={styles.place}>
          <View
            style={[styles.square, { backgroundColor: theme.colors.accent }]}
          />
          <Text variant="callout" numberOfLines={1} style={styles.placeText}>
            {trip.to.label}
          </Text>
        </View>
        {showSeats && (
          <View style={styles.seats}>
            <SeatDots total={trip.seatsTotal} booked={trip.seatsBooked} />
            <Text
              variant="caption"
              color={left === 0 ? "textTertiary" : "success"}
              weight="600"
            >
              {seatsText}
            </Text>
          </View>
        )}
      </View>
      {onPress && (
        <Icon
          name="chevron-forward"
          size={18}
          color={theme.colors.textTertiary}
          flipInRTL
        />
      )}
    </View>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      {body}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 64,
  },
  time: { minWidth: 62, alignItems: "flex-start" },
  rail: { width: 1, alignSelf: "stretch" },
  main: { flex: 1, gap: 4 },
  place: { flexDirection: "row", alignItems: "center", gap: 8 },
  placeText: { flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  square: { width: 8, height: 8, borderRadius: 2 },
  seats: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
});
