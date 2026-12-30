import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  Button,
  Card,
  Chip,
  Divider,
  errorCodeOf,
  Icon,
  Rating,
  Screen,
  ScreenHeader,
  Text,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import {
  useDriver,
  useDriverReviews,
  useDriverTrips,
  useMe,
  useOpenDirectThread,
} from "@/services/queries";
import type { Trip } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

import { AreasMap } from "../shared/areas-map";
import { CarLine } from "../shared/car-line";
import { personFirstName, personName } from "../shared/person";
import { PriceNote } from "../shared/price-note";
import { TripRow } from "../shared/trip-row";
import { VerifiedBadge } from "../shared/verified-badge";
import {
  DetailError,
  DetailSkeleton,
  FooterActions,
  Section,
  StatTile,
} from "./detail-parts";

const TRIPS_SHOWN = 4;

/** The first trip with a free seat that has not left yet. */
export function firstBookableTrip(trips: readonly Trip[]): Trip | null {
  return (
    trips.find(
      (trip) =>
        trip.status === "scheduled" && trip.seatsBooked < trip.seatsTotal,
    ) ?? null
  );
}

export function DriverProfileScreen({ driverId }: { driverId: string }) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const theme = useTheme();
  const f = useFormat();
  const toast = useToast();
  const me = useMe();
  const driverQuery = useDriver(driverId);
  const trips = useDriverTrips(driverId);
  const reviews = useDriverReviews(driverId);
  const openThread = useOpenDirectThread();
  const [allTrips, setAllTrips] = useState(false);

  const driver = driverQuery.data;
  const bookable = firstBookableTrip(trips.data ?? []);
  const isMe = me.data?.id === driverId;

  const message = () => {
    openThread.mutate(
      { userId: driverId },
      {
        onSuccess: (thread) =>
          router.push({
            pathname: "/chat/[threadId]",
            params: { threadId: thread.id },
          }),
        onError: (error) =>
          toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
      },
    );
  };

  const footer = driver && !isMe && (
    <FooterActions
      stacked
      secondary={{
        title: t("profile.message"),
        icon: { name: "chatbubble-ellipses-outline" },
        onPress: message,
        loading: openThread.isPending,
        testID: "driver-message",
      }}
      primary={{
        title: bookable ? t("profile.book") : t("profile.noBookable"),
        icon: { name: "calendar-outline" },
        disabled: !bookable,
        onPress: () =>
          bookable &&
          router.push({
            pathname: "/book/[tripId]",
            params: { tripId: bookable.id },
          }),
        testID: "driver-book",
      }}
    />
  );

  return (
    <Screen
      scroll
      header={<ScreenHeader back title={t("profile.title")} />}
      footer={footer || undefined}
      contentContainerStyle={styles.content}
    >
      {driverQuery.isPending ? (
        <DetailSkeleton />
      ) : driverQuery.isError || !driver ? (
        <DetailError
          error={driverQuery.error}
          onRetry={() => void driverQuery.refetch()}
        />
      ) : (
        <>
          <View style={styles.hero}>
            <Avatar
              name={personName(driver.profile, f.language)}
              color={driver.profile.avatarColor}
              uri={driver.profile.avatarUrl}
              size={76}
              verified={driver.verification === "verified"}
            />
            <View style={styles.heroText}>
              <Text variant="title" numberOfLines={2}>
                {personName(driver.profile, f.language)}
              </Text>
              <Rating
                value={driver.profile.rating}
                count={driver.profile.ratingCount}
              />
              {driver.verification === "verified" && <VerifiedBadge />}
            </View>
          </View>

          <Card variant="outlined" padding="sm">
            <View style={styles.stats}>
              <StatTile
                value={f.number(driver.reliability, {
                  style: "percent",
                  maximumFractionDigits: 0,
                })}
                label={t("profile.reliability")}
              />
              <View
                style={[
                  styles.statRule,
                  { backgroundColor: theme.colors.border },
                ]}
              />
              <StatTile
                value={f.number(driver.completedTrips)}
                label={t("profile.trips")}
              />
              {driver.responseMinutes != null && (
                <>
                  <View
                    style={[
                      styles.statRule,
                      { backgroundColor: theme.colors.border },
                    ]}
                  />
                  <StatTile
                    value={t("profile.replyValue", {
                      n: f.number(driver.responseMinutes),
                    })}
                    label={t("profile.reply")}
                  />
                </>
              )}
            </View>
          </Card>

          {driver.bio ? (
            <Text variant="body" color="textSecondary">
              {driver.bio}
            </Text>
          ) : null}

          <Section title={t("profile.upcoming")}>
            {trips.isPending ? (
              <DetailSkeleton />
            ) : (trips.data ?? []).length === 0 ? (
              <Text variant="callout" color="textSecondary">
                {t("profile.noTrips")}
              </Text>
            ) : (
              <View style={styles.list}>
                {(trips.data ?? [])
                  .slice(0, allTrips ? undefined : TRIPS_SHOWN)
                  .map((trip) => (
                    <TripRow
                      key={trip.id}
                      trip={trip}
                      onPress={() =>
                        router.push({
                          pathname: "/trips/[id]",
                          params: { id: trip.id },
                        })
                      }
                    />
                  ))}
                {!allTrips && (trips.data ?? []).length > TRIPS_SHOWN && (
                  <Button
                    title={t("profile.showAllTrips")}
                    variant="tertiary"
                    size="md"
                    onPress={() => setAllTrips(true)}
                  />
                )}
              </View>
            )}
            <PriceNote />
          </Section>

          <Section title={t("profile.car")}>
            <Card variant="outlined" padding="md">
              <View style={styles.list}>
                <CarLine vehicle={driver.vehicle} showPlate />
                <Text variant="caption" color="textSecondary">
                  {f.join([
                    t("car.seats", {
                      count: driver.vehicle.seats,
                      n: f.number(driver.vehicle.seats),
                    }),
                    driver.vehicle.year
                      ? f.number(driver.vehicle.year, { useGrouping: false })
                      : null,
                  ])}
                </Text>
              </View>
            </Card>
          </Section>

          <Section title={t("profile.areas")}>
            <AreasMap bases={driver.bases} />
            <Text variant="caption" color="textSecondary">
              {t("profile.areasNote")}
            </Text>
          </Section>

          <Section title={t("profile.preferences")}>
            <View style={styles.list}>
              <PrefRow
                icon={
                  driver.preferences.smokingAllowed
                    ? "flame-outline"
                    : "ban-outline"
                }
                text={t(
                  driver.preferences.smokingAllowed
                    ? "profile.smokingYes"
                    : "profile.smokingNo",
                )}
              />
              <PrefRow
                icon="briefcase-outline"
                text={t(
                  driver.preferences.luggageOk
                    ? "profile.luggageYes"
                    : "profile.luggageNo",
                )}
              />
              {driver.preferences.note ? (
                <PrefRow
                  icon="chatbox-ellipses-outline"
                  text={driver.preferences.note}
                />
              ) : null}
            </View>
            {driver.profile.languages.length > 0 && (
              <View style={styles.langs}>
                <Text variant="callout" color="textSecondary">
                  {t("profile.languages")}
                </Text>
                {driver.profile.languages.map((l) => (
                  <Chip key={l} size="sm" label={t(`languages.${l}`)} />
                ))}
              </View>
            )}
          </Section>

          <Section title={t("profile.reviews")}>
            {(reviews.data ?? []).length === 0 ? (
              <Text variant="callout" color="textSecondary">
                {t("profile.noReviews")}
              </Text>
            ) : (
              <View style={styles.list}>
                {(reviews.data ?? []).slice(0, 5).map((review, index) => (
                  <View key={review.id} style={styles.review}>
                    {index > 0 && <Divider />}
                    <View style={styles.reviewHead}>
                      <Text
                        variant="callout"
                        weight="600"
                        style={styles.reviewName}
                      >
                        {personFirstName(review.author, f.language)}
                      </Text>
                      <Rating value={review.stars} size="sm" />
                      <Text variant="caption" color="textTertiary">
                        {f.relativeTime(review.createdAt)}
                      </Text>
                    </View>
                    {review.comment ? (
                      <Text variant="callout" color="textSecondary">
                        {review.comment}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </Section>
        </>
      )}
    </Screen>
  );
}

function PrefRow({
  icon,
  text,
}: {
  icon:
    | "flame-outline"
    | "ban-outline"
    | "briefcase-outline"
    | "chatbox-ellipses-outline";
  text: string;
}) {
  return (
    <View style={styles.pref}>
      <Icon name={icon} size={18} color="textSecondary" />
      <Text variant="callout" style={styles.prefText}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, paddingTop: spacing.sm },
  hero: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  heroText: { flex: 1, gap: 6 },
  stats: { flexDirection: "row", alignItems: "center" },
  statRule: { width: 1, height: 32 },
  list: { gap: spacing.xs },
  pref: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  prefText: { flex: 1 },
  langs: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  review: { gap: 4 },
  reviewHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    flexWrap: "wrap",
  },
  reviewName: { flexShrink: 1 },
});
