import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Avatar, Card, Rating, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import type { DriverSummary } from "@/services/types";
import { useTheme } from "@/theme";

import { CarLine } from "./car-line";
import { personName } from "./person";
import { PriceNote } from "./price-note";
import { TripRow } from "./trip-row";
import { VerifiedBadge } from "./verified-badge";

export interface DriverCardProps {
  summary: DriverSummary;
  onPress: () => void;
  /** Called when a trip row is tapped (default: the card's own onPress). */
  onTripPress?: (tripId: string) => void;
  selected?: boolean;
}

/** One row of "Drivers near you". Never shows a price; only the neighbourhood, never an address. */
export function DriverCard({
  summary,
  onPress,
  onTripPress,
  selected = false,
}: DriverCardProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation("rides");
  const { driver, nearestBase, distanceM, nextTrips } = summary;
  const name = personName(driver.profile, f.language);
  const base =
    driver.bases.find((b) => b.kind === nearestBase) ?? driver.bases[0];
  const area = base
    ? t(base.kind === "home" ? "card.homeArea" : "card.workArea", {
        area: base.areaName,
      })
    : null;
  const away = t("card.away", {
    distance: f.distance(distanceM, { approximate: true }),
  });
  const rating =
    driver.profile.rating == null
      ? t("profile.noRating")
      : f.number(driver.profile.rating, { maximumFractionDigits: 1 });
  const label = t("card.a11y", {
    name,
    rating,
    car: `${driver.vehicle.make} ${driver.vehicle.model}`,
    area: area ?? "",
  });

  return (
    <Card
      variant="elevated"
      padding="md"
      onPress={onPress}
      holdsButtons={nextTrips.length > 0}
      accessibilityLabel={label}
      style={
        selected
          ? { borderColor: theme.colors.primary, borderWidth: 2 }
          : undefined
      }
    >
      <View style={styles.stack}>
        <View style={styles.head}>
          <Avatar
            name={name}
            color={driver.profile.avatarColor}
            uri={driver.profile.avatarUrl}
            size={52}
            verified={driver.verification === "verified"}
          />
          <View style={styles.headText}>
            <View style={styles.nameRow}>
              <Text variant="headline" numberOfLines={1} style={styles.name}>
                {name}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Rating
                value={driver.profile.rating}
                count={driver.profile.ratingCount}
                size="sm"
              />
              {driver.verification === "verified" && <VerifiedBadge compact />}
            </View>
          </View>
        </View>
        <CarLine vehicle={driver.vehicle} />
        {area && (
          <Text variant="callout" color="textSecondary" numberOfLines={2}>
            {f.join([area, away])}
          </Text>
        )}
        {nextTrips.length > 0 ? (
          <View style={styles.trips}>
            {nextTrips.slice(0, 2).map((trip) => (
              <TripRow
                key={trip.id}
                trip={trip}
                onPress={() => (onTripPress ? onTripPress(trip.id) : onPress())}
              />
            ))}
          </View>
        ) : (
          <Text variant="callout" color="textSecondary">
            {t("card.noTrips")}
          </Text>
        )}
        <PriceNote />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  headText: { flex: 1, gap: 4 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flexShrink: 1 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  trips: { gap: 8 },
});
