import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";

import {
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  Icon,
  SectionHeader,
  SkeletonList,
  Text,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import {
  useMyDriverProfile,
  useMyTrips,
  useTripBookings,
} from "@/services/queries";
import type { BookingWithContext, Trip } from "@/services/types";
import { useTheme } from "@/theme";
import { layout, spacing } from "@/theme/tokens";

import { StatusPill } from "../shared/status-pill";
import { TripRow } from "../shared/trip-row";
import { RequestRow } from "./request-row";

/** Trips grouped by day, in the order given (already soonest first). */
export function groupByDate(
  trips: readonly Trip[],
): { date: string; trips: Trip[] }[] {
  const groups: { date: string; trips: Trip[] }[] = [];
  for (const trip of trips) {
    const last = groups[groups.length - 1];
    if (last && last.date === trip.date) last.trips.push(trip);
    else groups.push({ date: trip.date, trips: [trip] });
  }
  return groups;
}

/** The driver side of the Rides tab: verification, posting, tomorrow's trips and the requests waiting on them. */
export function DriverHome() {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const theme = useTheme();
  const profile = useMyDriverProfile();
  const trips = useMyTrips();
  const verification = profile.data?.profile.verification;
  const hasBases = (profile.data?.profile.bases.length ?? 0) >= 2;

  const active = (trips.data ?? []).filter(
    (trip) => trip.status === "scheduled" || trip.status === "in_progress",
  );
  const groups = groupByDate(active);

  let body;
  if (trips.isPending) body = <SkeletonList rows={3} style={styles.skeleton} />;
  else if (trips.isError && !trips.data)
    body = (
      <ErrorState error={trips.error} onRetry={() => void trips.refetch()} />
    );
  else if (groups.length === 0)
    body = (
      <EmptyState
        illustration="trips"
        title={t("driver.home.emptyTitle")}
        message={t("driver.home.emptyMessage")}
        action={{
          label: t("driver.home.post"),
          onPress: () => router.push("/driver/post-trip"),
        }}
      />
    );
  else
    body = (
      <View style={styles.groups}>
        {groups.map((group) => (
          <View key={group.date} style={styles.group}>
            <SectionHeader title={f.dayLabel(group.date)} />
            {group.trips.map((trip) => (
              <DriverTripCard key={trip.id} trip={trip} />
            ))}
          </View>
        ))}
      </View>
    );

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      testID="driver-home"
    >
      {verification === "pending" && (
        <Banner
          tone="primary"
          icon={{ name: "time-outline" }}
          title={t("driver.home.verifyPendingTitle")}
          message={t("driver.home.verifyPendingMessage")}
          testID="driver-verify-pending"
        />
      )}
      {verification === "rejected" && (
        <Banner
          tone="danger"
          icon={{ name: "alert-circle-outline" }}
          title={t("driver.home.verifyRejectedTitle")}
          message={t("driver.home.verifyRejectedMessage")}
          action={{
            label: t("driver.home.verifyRejectedAction"),
            onPress: () => router.push("/driver/setup"),
          }}
        />
      )}
      {verification === "verified" && (
        <View style={styles.verified}>
          <Icon
            name="shield-checkmark"
            size={18}
            color={theme.colors.success}
          />
          <Text
            variant="callout"
            weight="600"
            style={{ color: theme.colors.success }}
          >
            {t("driver.home.verifiedChip")}
          </Text>
        </View>
      )}

      <Button
        title={t("driver.home.post")}
        icon={{ name: "add-circle" }}
        size="lg"
        fullWidth
        onPress={() => router.push("/driver/post-trip")}
        testID="driver-post-trip"
      />

      {hasBases && (
        <View style={styles.quick}>
          <Text variant="caption" color="textSecondary">
            {t("driver.home.quickTitle")}
          </Text>
          <View style={styles.chips}>
            <Chip
              label={t("driver.home.quickMorning")}
              icon={{ name: "sunny-outline" }}
              onPress={() =>
                router.push({
                  pathname: "/driver/post-trip",
                  params: { template: "morning" },
                })
              }
              testID="driver-template-morning"
            />
            <Chip
              label={t("driver.home.quickEvening")}
              icon={{ name: "moon-outline" }}
              onPress={() =>
                router.push({
                  pathname: "/driver/post-trip",
                  params: { template: "evening" },
                })
              }
              testID="driver-template-evening"
            />
          </View>
        </View>
      )}

      {trips.isError && trips.data && (
        <Banner
          tone="warning"
          message={t("driver.home.staleBanner")}
          action={{
            label: t("driver.home.retry"),
            onPress: () => void trips.refetch(),
          }}
        />
      )}

      {body}
    </ScrollView>
  );
}

function DriverTripCard({ trip }: { trip: Trip }) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const bookings = useTripBookings(
    trip.status === "scheduled" ? trip.id : null,
  );
  const requests: BookingWithContext[] = (bookings.data ?? []).filter(
    (b) => b.booking.status === "requested",
  );

  return (
    <Card
      variant="outlined"
      padding="sm"
      style={styles.card}
      testID={`driver-trip-${trip.id}`}
    >
      <TripRow
        trip={trip}
        hideDay
        onPress={() =>
          router.push({
            pathname: "/driver/trips/[id]",
            params: { id: trip.id },
          })
        }
      />
      {trip.status === "in_progress" && (
        <StatusPill
          tone="success"
          label={t("driver.trip.status.in_progress")}
          style={styles.badge}
        />
      )}
      {requests.length > 0 && (
        <View style={styles.requests} testID={`driver-requests-${trip.id}`}>
          <StatusPill
            tone="accent"
            label={t("driver.home.tripWaiting", {
              count: requests.length,
              n: f.number(requests.length),
            })}
            style={styles.badge}
          />
          {requests.map((item, i) => (
            <View key={item.booking.id} style={styles.request}>
              {i > 0 && <Divider />}
              <RequestRow item={item} testID={`request-${item.booking.id}`} />
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.xs,
    paddingBottom: spacing.huge,
    gap: spacing.md,
  },
  skeleton: { paddingTop: spacing.sm },
  verified: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  quick: { gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  groups: { gap: spacing.lg },
  group: { gap: spacing.xs },
  card: { gap: spacing.sm },
  badge: { alignSelf: "flex-start" },
  requests: { gap: spacing.sm, paddingHorizontal: spacing.xxs },
  request: { gap: spacing.sm },
});
