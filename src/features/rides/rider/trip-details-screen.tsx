import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  AvatarStack,
  Banner,
  Card,
  Icon,
  Rating,
  Screen,
  ScreenHeader,
  Text,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useDriver, useMe, useMyBookings, useTrip } from "@/services/queries";
import type { BookingWithContext, Trip } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";
import { todayInBaghdad } from "@/utils/time";

import { CarLine } from "../shared/car-line";
import { personFirstName, personName } from "../shared/person";
import { PriceNote } from "../shared/price-note";
import { SeatDots } from "../shared/seat-dots";
import { VerifiedBadge } from "../shared/verified-badge";
import {
  DetailError,
  DetailSkeleton,
  FooterActions,
  Section,
} from "./detail-parts";

export type TripBookability =
  | "bookable"
  | "full"
  | "cancelled"
  | "started"
  | "completed"
  | "mine"
  | "booked";

/** Whether a rider can still ask for a seat, and if not, why. */
export function tripBookability(
  trip: Trip,
  myBooking: BookingWithContext | undefined,
  meId: string | undefined,
  today: string,
): TripBookability {
  if (meId && trip.driverId === meId) return "mine";
  if (myBooking) return "booked";
  if (trip.status === "cancelled") return "cancelled";
  if (trip.status === "in_progress") return "started";
  if (trip.status === "completed" || trip.date < today) return "completed";
  if (trip.seatsBooked >= trip.seatsTotal) return "full";
  return "bookable";
}

export function TripDetailsScreen({ tripId }: { tripId: string }) {
  const { t } = useTranslation("rides");
  const theme = useTheme();
  const f = useFormat();
  const me = useMe();
  const tripQuery = useTrip(tripId);
  const trip = tripQuery.data;
  const driverQuery = useDriver(trip?.driverId);
  const bookings = useMyBookings();
  const driver = driverQuery.data;

  const myBooking = (bookings.data ?? []).find(
    (b) =>
      b.booking.tripId === tripId &&
      (b.booking.status === "requested" || b.booking.status === "confirmed"),
  );
  const state = trip
    ? tripBookability(trip, myBooking, me.data?.id, todayInBaghdad())
    : null;
  const seatsLeft = trip ? Math.max(0, trip.seatsTotal - trip.seatsBooked) : 0;

  let footer = null;
  if (trip && state && state !== "mine") {
    if (state === "bookable") {
      footer = (
        <FooterActions
          primary={{
            title: t("tripDetails.book"),
            icon: { name: "calendar-outline" },
            onPress: () =>
              router.push({ pathname: "/book/[tripId]", params: { tripId } }),
            testID: "trip-book",
          }}
        />
      );
    } else if (state === "booked" && myBooking) {
      footer = (
        <FooterActions
          primary={{
            title: t("tripDetails.viewBooking"),
            icon: { name: "receipt-outline" },
            onPress: () =>
              router.push({
                pathname: "/bookings/[id]",
                params: { id: myBooking.booking.id },
              }),
          }}
        />
      );
    }
  }

  const note =
    state === "full" ||
    state === "cancelled" ||
    state === "started" ||
    state === "completed"
      ? t(`tripDetails.${state}`)
      : state === "booked"
        ? t("tripDetails.yours")
        : null;

  return (
    <Screen
      scroll
      header={<ScreenHeader back title={t("tripDetails.title")} />}
      footer={footer || undefined}
      contentContainerStyle={styles.content}
    >
      {tripQuery.isPending ? (
        <DetailSkeleton />
      ) : tripQuery.isError || !trip ? (
        <DetailError
          error={tripQuery.error}
          onRetry={() => void tripQuery.refetch()}
        />
      ) : (
        <>
          <Card variant="elevated" padding="lg">
            <View style={styles.stack}>
              <View style={styles.when}>
                <View style={styles.whenText}>
                  <Text variant="display" tabular>
                    {f.tripTime(trip.departureTime)}
                  </Text>
                  <Text variant="bodyStrong" color="textSecondary">
                    {f.dayLabel(trip.date)}
                  </Text>
                </View>
                <View
                  style={[
                    styles.flexPill,
                    { backgroundColor: theme.colors.surfaceAlt },
                  ]}
                >
                  <Icon name="time-outline" size={16} color="textSecondary" />
                  <Text variant="caption" weight="600" color="textSecondary">
                    {trip.flexMinutes > 0
                      ? t("trip.flexible", { n: f.number(trip.flexMinutes) })
                      : t("trip.noFlex")}
                  </Text>
                </View>
              </View>

              <View style={styles.route}>
                <View style={styles.rail}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: theme.colors.primary },
                    ]}
                  />
                  <View
                    style={[
                      styles.line,
                      { backgroundColor: theme.colors.border },
                    ]}
                  />
                  <View
                    style={[
                      styles.square,
                      { backgroundColor: theme.colors.accent },
                    ]}
                  />
                </View>
                <View style={styles.places}>
                  <View>
                    <Text variant="caption" color="textSecondary">
                      {t("tripDetails.from")}
                    </Text>
                    <Text variant="bodyStrong">{trip.from.label}</Text>
                  </View>
                  <View>
                    <Text variant="caption" color="textSecondary">
                      {t("tripDetails.to")}
                    </Text>
                    <Text variant="bodyStrong">{trip.to.label}</Text>
                  </View>
                </View>
              </View>
              <Text variant="caption" color="textSecondary">
                {t("tripDetails.approxNote")}
              </Text>
            </View>
          </Card>

          {note && (
            <Banner
              tone={state === "booked" ? "success" : "warning"}
              message={note}
            />
          )}

          <Section title={t("tripDetails.seats")}>
            <View style={styles.seats}>
              <SeatDots total={trip.seatsTotal} booked={trip.seatsBooked} />
              <Text
                variant="callout"
                weight="600"
                color={seatsLeft === 0 ? "textTertiary" : "success"}
              >
                {seatsLeft === 0
                  ? t("card.full")
                  : t("card.seatsLeft", {
                      count: seatsLeft,
                      n: f.number(seatsLeft),
                    })}
              </Text>
            </View>
          </Section>

          <Section title={t("tripDetails.riders")}>
            {(trip.riders ?? []).length === 0 ? (
              <Text variant="callout" color="textSecondary">
                {t("tripDetails.noRiders")}
              </Text>
            ) : (
              <View style={styles.riders}>
                <AvatarStack
                  size={40}
                  people={(trip.riders ?? []).map((r) => ({
                    name: personName(r, f.language),
                    color: r.avatarColor,
                    uri: r.avatarUrl,
                  }))}
                />
                <Text
                  variant="callout"
                  style={styles.riderNames}
                  numberOfLines={2}
                >
                  {(trip.riders ?? [])
                    .map((r) => personFirstName(r, f.language))
                    .join(f.language === "en" ? ", " : "، ")}
                </Text>
              </View>
            )}
          </Section>

          {trip.note ? (
            <Section title={t("tripDetails.note")}>
              <Text variant="body" color="textSecondary">
                {trip.note}
              </Text>
            </Section>
          ) : null}

          <Section title={t("tripDetails.driver")}>
            {driverQuery.isPending ? (
              <DetailSkeleton />
            ) : driver ? (
              <Card
                variant="outlined"
                padding="md"
                onPress={() =>
                  router.push({
                    pathname: "/drivers/[id]",
                    params: { id: driver.userId },
                  })
                }
                accessibilityLabel={personName(driver.profile, f.language)}
              >
                <View style={styles.driver}>
                  <Avatar
                    name={personName(driver.profile, f.language)}
                    color={driver.profile.avatarColor}
                    uri={driver.profile.avatarUrl}
                    size={48}
                    verified={driver.verification === "verified"}
                  />
                  <View style={styles.driverText}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {personName(driver.profile, f.language)}
                    </Text>
                    <View style={styles.driverMeta}>
                      <Rating
                        value={driver.profile.rating}
                        count={driver.profile.ratingCount}
                        size="sm"
                      />
                      {driver.verification === "verified" && (
                        <VerifiedBadge compact />
                      )}
                    </View>
                    <CarLine vehicle={driver.vehicle} />
                  </View>
                  <Icon
                    name="chevron-forward"
                    size={18}
                    color="textTertiary"
                    flipInRTL
                  />
                </View>
              </Card>
            ) : null}
            <PriceNote />
          </Section>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, paddingTop: spacing.sm },
  stack: { gap: spacing.md },
  when: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  whenText: { flexShrink: 1 },
  flexPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  route: { flexDirection: "row", gap: spacing.sm },
  rail: { alignItems: "center", paddingVertical: 6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  square: { width: 12, height: 12, borderRadius: 3 },
  line: { width: 2, flex: 1, marginVertical: 4, minHeight: 18 },
  places: { flex: 1, gap: spacing.md },
  seats: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  riders: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  riderNames: { flex: 1 },
  driver: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  driverText: { flex: 1, gap: 4 },
  driverMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    flexWrap: "wrap",
  },
});
