import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";

import {
  Avatar,
  Badge,
  Card,
  Icon,
  SectionHeader,
  Text,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useMyBookings } from "@/services/queries";
import type { BookingWithContext } from "@/services/types";
import { spacing } from "@/theme/tokens";
import { todayInBaghdad } from "@/utils/time";

import { personName } from "../shared/person";

/** The rider's requested and confirmed rides that are still ahead, soonest first. */
export function upcomingRides(
  bookings: readonly BookingWithContext[],
  today: string,
): BookingWithContext[] {
  return bookings
    .filter(
      (b) =>
        (b.booking.status === "requested" ||
          b.booking.status === "confirmed") &&
        b.trip.date >= today &&
        b.trip.status !== "completed",
    )
    .sort((a, b) =>
      `${a.trip.date} ${a.trip.departureTime}`.localeCompare(
        `${b.trip.date} ${b.trip.departureTime}`,
      ),
    );
}

export function UpcomingStrip() {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const bookings = useMyBookings();
  const rides = upcomingRides(bookings.data ?? [], todayInBaghdad());
  if (rides.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <SectionHeader title={t("upcoming.title")} style={styles.header} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {rides.map(({ booking, trip, driver }) => {
          const name = personName(driver.profile, f.language);
          const confirmed = booking.status === "confirmed";
          const statusText = confirmed
            ? t("upcoming.confirmed")
            : t("upcoming.pending");
          const when = t("upcoming.when", {
            day: f.dayLabel(trip.date),
            time: f.tripTime(trip.departureTime),
          });
          return (
            <Card
              key={booking.id}
              variant="elevated"
              padding="md"
              style={styles.card}
              onPress={() =>
                router.push({
                  pathname: "/bookings/[id]",
                  params: { id: booking.id },
                })
              }
              accessibilityLabel={t("upcoming.a11y", {
                day: f.dayLabel(trip.date),
                time: f.tripTime(trip.departureTime),
                name,
                status: statusText,
              })}
            >
              <View style={styles.cardBody}>
                <View style={styles.top}>
                  <Text
                    variant="bodyStrong"
                    numberOfLines={1}
                    style={styles.when}
                  >
                    {when}
                  </Text>
                  <Icon
                    name="chevron-forward"
                    size={16}
                    color="textTertiary"
                    flipInRTL
                  />
                </View>
                <View style={styles.who}>
                  <Avatar
                    name={name}
                    color={driver.profile.avatarColor}
                    uri={driver.profile.avatarUrl}
                    size={36}
                  />
                  <View style={styles.whoText}>
                    <Text variant="callout" weight="600" numberOfLines={1}>
                      {name}
                    </Text>
                    <Text
                      variant="caption"
                      color="textSecondary"
                      numberOfLines={1}
                    >
                      {t("trip.route", {
                        from: trip.from.label,
                        to: trip.to.label,
                      })}
                    </Text>
                  </View>
                </View>
                <View style={styles.status}>
                  <Badge
                    label={statusText}
                    tone={confirmed ? "success" : "warning"}
                    soft
                  />
                  <Text variant="caption" color="textSecondary">
                    {t("upcoming.seats", {
                      count: booking.seats,
                      n: f.number(booking.seats),
                    })}
                  </Text>
                </View>
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.sm },
  header: { paddingHorizontal: 0 },
  row: { gap: spacing.sm, paddingEnd: spacing.lg },
  card: { width: 268 },
  cardBody: { gap: spacing.sm },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.xs,
  },
  when: { flexShrink: 1 },
  who: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  whoText: { flex: 1 },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
});
