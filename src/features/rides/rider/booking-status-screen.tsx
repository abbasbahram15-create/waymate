import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Share, StyleSheet, View } from "react-native";

import {
  Avatar,
  Banner,
  Button,
  Card,
  errorCodeOf,
  Icon,
  Rating,
  Screen,
  ScreenHeader,
  Text,
  usePrompt,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { services } from "@/services";
import {
  qk,
  useBooking,
  useCancelBooking,
  useLiveTrip,
  useSendMessage,
} from "@/services/queries";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";
import { todayInBaghdad } from "@/utils/time";
import { haptic } from "@/utils/haptics";

import { CarLine } from "../shared/car-line";
import { personName } from "../shared/person";
import { TripRow } from "../shared/trip-row";
import { VerifiedBadge } from "../shared/verified-badge";
import {
  DetailError,
  DetailSkeleton,
  FooterActions,
  Section,
} from "./detail-parts";
import { LiveTripMap } from "./live-trip-map";
import { PickupMap } from "./pickup-map";
import { RateSheet } from "./rate-sheet";
import { shareTripText } from "./share-trip";
import { StatusTimeline } from "./status-timeline";
import { isOnTheRoad, timelineStep, TIMELINE_STEPS } from "./timeline";

const CANCEL_REASONS = ["plans", "found", "late", "wrongPlace"] as const;

export function BookingStatusScreen({ bookingId }: { bookingId: string }) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const theme = useTheme();
  const f = useFormat();
  const toast = useToast();
  const prompt = usePrompt();
  const client = useQueryClient();
  const query = useBooking(bookingId);
  const cancel = useCancelBooking();
  const ctx = query.data;
  const tripDayCandidate =
    !!ctx &&
    ctx.booking.status === "confirmed" &&
    ctx.trip.date <= todayInBaghdad();
  const live = useLiveTrip(ctx?.trip.id, tripDayCandidate);
  const sendMessage = useSendMessage(ctx?.booking.threadId ?? "");
  const [rating, setRating] = useState(false);

  const header = <ScreenHeader back title={t("status.title")} />;

  if (query.isPending) {
    return (
      <Screen scroll header={header}>
        <DetailSkeleton />
      </Screen>
    );
  }
  if (query.isError || !ctx) {
    return (
      <Screen scroll header={header}>
        <DetailError error={query.error} onRetry={() => void query.refetch()} />
      </Screen>
    );
  }

  const { booking, trip, driver } = ctx;
  const name = personName(driver.profile, f.language);
  const step = timelineStep(booking, live.data);
  const active =
    booking.status === "requested" || booking.status === "confirmed";
  const confirmed = booking.status === "confirmed";
  const phase = live.data?.phase ?? "not_started";
  const showLive =
    confirmed &&
    live.data != null &&
    phase !== "not_started" &&
    live.data.driverLocation != null;
  const canCancel = active && !isOnTheRoad(step);
  const canRate =
    booking.status === "completed" && booking.ratingByRider == null;

  const headlineKey =
    step === "cancelled"
      ? "cancelled"
      : step === "declined"
        ? "declined"
        : TIMELINE_STEPS[step];

  const openChat = () => {
    if (booking.threadId)
      router.push({
        pathname: "/chat/[threadId]",
        params: { threadId: booking.threadId },
      });
  };

  const share = async () => {
    try {
      await Share.share({ message: shareTripText(ctx, f) });
    } catch {
      toast.show({ message: t("status.share.unavailable"), tone: "neutral" });
    }
  };

  const askCancel = async () => {
    const reason = await prompt({
      title: t("status.cancel.title"),
      message: t("status.cancel.message", { name }),
      choices: CANCEL_REASONS.map((r) => t(`status.cancel.reasons.${r}`)),
      allowOther: true,
      placeholder: t("status.cancel.placeholder"),
      maxLength: 80,
      confirmLabel: t("status.cancel.confirm"),
    });
    if (reason == null) return;
    cancel.mutate(
      { bookingId: booking.id, reason: reason.trim() || undefined },
      {
        onSuccess: () =>
          toast.show({ message: t("status.cancel.done"), tone: "success" }),
        onError: (error) =>
          toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
      },
    );
  };

  const imOutside = () => {
    if (!booking.threadId) return;
    haptic("success");
    sendMessage.mutate(
      {
        kind: "text",
        text: t("status.outsideText"),
        clientId: `outside-${booking.id}-${Date.now()}`,
      },
      {
        onSuccess: () =>
          toast.show({ message: t("status.outsideSent"), tone: "success" }),
        onError: (error) =>
          toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
      },
    );
  };

  const simulate = async () => {
    try {
      await services.demo?.simulateTripDay(booking.id);
      await Promise.all([
        client.invalidateQueries({ queryKey: qk.booking(booking.id) }),
        client.invalidateQueries({ queryKey: qk.liveTrip(trip.id) }),
      ]);
      toast.show({ message: t("status.demo.done"), tone: "success" });
    } catch (error) {
      toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" });
    }
  };

  /** A hyphen inside a name must not split the 26px headline across two lines. */
  const headlineName = name.replace(/-/g, "\u2011");
  const price = booking.agreedPrice;
  const footer =
    active && booking.status !== "requested" ? (
      <FooterActions
        secondary={{
          title: t("status.actions.sos"),
          icon: { name: "warning" },
          variant: "danger",
          onPress: () => router.push("/safety"),
          testID: "booking-sos",
        }}
        primary={{
          title: t("status.actions.chat"),
          icon: { name: "chatbubble-ellipses" },
          onPress: openChat,
          disabled: !booking.threadId,
          testID: "booking-chat",
        }}
      />
    ) : booking.threadId ? (
      <FooterActions
        primary={{
          title: t("status.actions.chat"),
          icon: { name: "chatbubble-ellipses-outline" },
          onPress: openChat,
          testID: "booking-chat",
        }}
      />
    ) : undefined;

  return (
    <Screen
      scroll
      header={header}
      footer={footer}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headline}>
        <Text variant="title" accessibilityRole="header">
          {headlineKey === "completed"
            ? t("status.headline.completed")
            : t(`status.headline.${headlineKey}`, { name: headlineName })}
        </Text>
        <Text variant="callout" color="textSecondary">
          {f.join([f.dayLabel(trip.date), f.tripTime(trip.departureTime)])}
        </Text>
        {booking.status === "requested" && canCancel && (
          <Button
            title={t("status.actions.cancel")}
            icon={{ name: "close-circle-outline" }}
            variant="ghost"
            size="sm"
            style={styles.cancelLink}
            loading={cancel.isPending}
            onPress={() => void askCancel()}
            testID="booking-cancel"
          />
        )}
      </View>

      {step === "cancelled" && (
        <Banner
          tone="neutral"
          message={
            booking.cancelledBy === "driver"
              ? t("status.cancelledBy.driver")
              : t("status.cancelledBy.rider")
          }
          title={
            booking.cancelReason
              ? t("status.reasonLabel", { reason: booking.cancelReason })
              : undefined
          }
        />
      )}
      {step === "declined" && (
        <Banner
          tone="warning"
          message={t("status.declinedMessage")}
          action={{
            label: t("status.findAnother"),
            onPress: () => router.replace("/rides"),
          }}
        />
      )}

      {typeof step === "number" && (
        <Card variant="elevated" padding="lg">
          <StatusTimeline step={step} />
        </Card>
      )}

      {showLive && live.data && (
        <Section title={t("status.live.title")}>
          <LiveTripMap live={live.data} pickup={booking.pickup.location} />
          {(phase === "driver_en_route" || phase === "arrived_at_pickup") && (
            <Button
              title={t("status.actions.outside")}
              icon={{ name: "walk" }}
              variant="accent"
              onPress={imOutside}
              loading={sendMessage.isPending}
              testID="booking-outside"
            />
          )}
        </Section>
      )}
      {confirmed &&
        !showLive &&
        trip.date <= todayInBaghdad() &&
        live.data &&
        phase === "not_started" && (
          <Banner
            tone="neutral"
            icon={{ name: "time-outline" }}
            message={t("status.live.waiting")}
          />
        )}

      {active &&
        (price ? (
          <Banner
            tone="success"
            icon={{ name: "checkmark-circle" }}
            message={t(
              price.per === "seat"
                ? "status.priceAgreedSeat"
                : "status.priceAgreedTrip",
              { price: f.currency(price.amount, price.currency) },
            )}
          />
        ) : (
          <Card
            variant="filled"
            padding="md"
            onPress={openChat}
            accessibilityLabel={t("status.priceNone")}
          >
            <View style={styles.priceNone}>
              <Icon name="chatbubbles" size={22} color="primary" />
              <View style={styles.flex}>
                <Text variant="bodyStrong">{t("status.priceNone")}</Text>
                <Text variant="callout" color="textSecondary">
                  {t("status.priceNoneMessage")}
                </Text>
              </View>
            </View>
          </Card>
        ))}
      {booking.status === "completed" && price && (
        <Banner
          tone="neutral"
          message={t(
            price.per === "seat"
              ? "status.priceAgreedSeat"
              : "status.priceAgreedTrip",
            { price: f.currency(price.amount, price.currency) },
          )}
        />
      )}

      {canRate && (
        <Card variant="filled" padding="md">
          <View style={styles.rate}>
            <Text variant="bodyStrong">{t("status.rate.title", { name })}</Text>
            <Button
              title={t("status.actions.rate")}
              icon={{ name: "star" }}
              onPress={() => setRating(true)}
              testID="booking-rate"
            />
          </View>
        </Card>
      )}
      {booking.status === "completed" && booking.ratingByRider != null && (
        <View style={styles.rated}>
          <Text variant="callout" color="textSecondary">
            {t("status.rate.yours")}
          </Text>
          <Rating value={booking.ratingByRider} size="sm" />
        </View>
      )}

      <Section title={t("profile.title")}>
        <Card
          variant="outlined"
          padding="md"
          onPress={() =>
            router.push({
              pathname: "/drivers/[id]",
              params: { id: driver.userId },
            })
          }
          accessibilityLabel={name}
        >
          <View style={styles.driver}>
            <Avatar
              name={name}
              color={driver.profile.avatarColor}
              uri={driver.profile.avatarUrl}
              size={52}
              verified={driver.verification === "verified"}
            />
            <View style={styles.flex}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {name}
              </Text>
              <View style={styles.meta}>
                <Rating
                  value={driver.profile.rating}
                  count={driver.profile.ratingCount}
                  size="sm"
                />
                {driver.verification === "verified" && (
                  <VerifiedBadge compact />
                )}
              </View>
            </View>
            <Icon
              name="chevron-forward"
              size={18}
              color="textTertiary"
              flipInRTL
            />
          </View>
        </Card>
        <Card variant="outlined" padding="md">
          <View style={styles.carBlock}>
            <Text variant="caption" color="textSecondary">
              {t("status.car")}
            </Text>
            <CarLine
              vehicle={driver.vehicle}
              showPlate={confirmed || booking.status === "completed"}
            />
            {booking.status === "requested" && (
              <Text
                variant="caption"
                color="textSecondary"
                testID="plate-locked"
              >
                {t("status.plateLocked")}
              </Text>
            )}
          </View>
        </Card>
      </Section>

      <Section title={t("status.trip")}>
        <TripRow
          trip={trip}
          showSeats={false}
          onPress={() =>
            router.push({ pathname: "/trips/[id]", params: { id: trip.id } })
          }
        />
        <Card variant="outlined" padding="md">
          <View style={styles.facts}>
            <Fact label={t("status.pickup")} value={booking.pickup.label} />
            <Fact label={t("status.seats")} value={f.number(booking.seats)} />
            {booking.dropoff?.label ? (
              <Fact label={t("status.dropoff")} value={booking.dropoff.label} />
            ) : null}
            {booking.note ? (
              <Fact label={t("status.note")} value={booking.note} />
            ) : null}
          </View>
        </Card>
        {active && !showLive && (
          <PickupMap pickup={booking.pickup.location} height={150} />
        )}
      </Section>

      <View style={styles.actions}>
        <Button
          title={t("status.actions.share")}
          icon={{ name: "share-outline" }}
          variant="secondary"
          fullWidth
          style={styles.action}
          onPress={() => void share()}
          testID="booking-share"
        />
        {canCancel && booking.status !== "requested" && (
          <Button
            title={t("status.actions.cancel")}
            icon={{ name: "close-circle-outline" }}
            variant="tertiary"
            fullWidth
            style={styles.action}
            loading={cancel.isPending}
            onPress={() => void askCancel()}
            testID="booking-cancel"
          />
        )}
      </View>

      {services.demo && confirmed && phase === "not_started" && (
        <Card variant="filled" padding="md">
          <View style={styles.demo}>
            <Text variant="bodyStrong" style={{ color: theme.colors.warning }}>
              {t("status.demo.title")}
            </Text>
            <Text variant="callout" color="textSecondary">
              {t("status.demo.message")}
            </Text>
            <Button
              title={t("status.actions.simulate")}
              icon={{ name: "flash-outline" }}
              variant="secondary"
              size="md"
              onPress={() => void simulate()}
              testID="booking-simulate"
            />
          </View>
        </Card>
      )}

      <RateSheet
        visible={rating}
        onClose={() => setRating(false)}
        bookingId={booking.id}
        driverName={name}
      />
    </Screen>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text variant="caption" color="textSecondary">
        {label}
      </Text>
      <Text variant="callout" weight="600">
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, paddingTop: spacing.sm },
  flex: { flex: 1, gap: 2 },
  headline: { gap: 4 },
  cancelLink: { alignSelf: "flex-start", marginTop: spacing.xxs },
  priceNone: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  rate: { gap: spacing.sm },
  rated: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  driver: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    flexWrap: "wrap",
  },
  carBlock: { gap: 4 },
  facts: { gap: spacing.sm },
  fact: { gap: 2 },
  actions: { flexDirection: "row", gap: spacing.xs },
  action: { flex: 1 },
  demo: { gap: spacing.xs },
});
