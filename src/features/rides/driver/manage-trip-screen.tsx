import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  Banner,
  Button,
  Card,
  Divider,
  EmptyState,
  errorCodeOf,
  Icon,
  IconButton,
  Screen,
  ScreenHeader,
  Text,
  useConfirm,
  usePrompt,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { isServiceError } from "@/services/contracts";
import {
  useCancelTrip,
  useCompleteTrip,
  useMarkPickedUp,
  useStartTrip,
  useTrip,
  useTripBookings,
} from "@/services/queries";
import type { BookingWithContext, Trip } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";
import { haptic } from "@/utils/haptics";
import { todayInBaghdad } from "@/utils/time";
import { startWindowState, tripStartWindow } from "@/utils/trip-window";

import { buildNavigateParams } from "@/features/navigation/engine/navigate-params";
import { useNow } from "@/features/navigation/use-now";

import { DetailError, DetailSkeleton, Section } from "../rider/detail-parts";
import { personFirstName, personName } from "../shared/person";
import { SeatDots } from "../shared/seat-dots";
import { StatusPill } from "../shared/status-pill";
import { TripRow } from "../shared/trip-row";
import { moveInOrder, pickupOrder, reconcileOrder } from "./pickup-order";
import { RateRidersSheet } from "./rate-riders-sheet";
import { RequestRow } from "./request-row";

const CANCEL_REASONS = ["car", "unwell", "plans", "road"] as const;
const STATUS_TONE = {
  scheduled: "primary",
  in_progress: "success",
  completed: "neutral",
  cancelled: "danger",
} as const;

export function ManageTripScreen({ tripId }: { tripId: string }) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const f = useFormat();
  const toast = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const tripQuery = useTrip(tripId);
  const bookingsQuery = useTripBookings(tripId);
  const start = useStartTrip();
  const complete = useCompleteTrip();
  const pickedUp = useMarkPickedUp();
  const cancel = useCancelTrip();
  const [saved, setSaved] = useState<string[]>([]);
  const [rating, setRating] = useState(false);
  const now = useNow();

  const trip = tripQuery.data;
  const header = (
    <ScreenHeader back={() => router.back()} title={t("driver.trip.title")} />
  );

  if (tripQuery.isPending) {
    return (
      <Screen scroll header={header}>
        <DetailSkeleton />
      </Screen>
    );
  }
  if (tripQuery.isError || !trip) {
    return (
      <Screen scroll header={header}>
        <DetailError
          error={tripQuery.error}
          onRetry={() => void tripQuery.refetch()}
        />
      </Screen>
    );
  }

  const all = bookingsQuery.data ?? [];
  const requests = all.filter((b) => b.booking.status === "requested");
  const riders = all.filter(
    (b) => b.booking.status === "confirmed" || b.booking.status === "completed",
  );
  const waiting = riders.filter(
    (b) => b.booking.status === "confirmed" && !b.booking.pickedUpAt,
  );
  const auto = pickupOrder(
    trip.from.location,
    riders.map((b) => ({
      id: b.booking.id,
      location: b.booking.pickup.location,
    })),
  );
  const order = reconcileOrder(saved, auto);
  const ordered = order
    .map((id) => riders.find((b) => b.booking.id === id))
    .filter((b): b is BookingWithContext => !!b);
  const unrated = riders.filter(
    (b) => b.booking.status === "completed" && b.booking.ratingByDriver == null,
  );
  const left = Math.max(0, trip.seatsTotal - trip.seatsBooked);
  const live = trip.status === "in_progress";
  const scheduled = trip.status === "scheduled";
  // Same rule as the server (src/utils/trip-window.ts): on the trip's day, from 2 h before departure, and
  // until 3 h after it must leave by.
  const startState = scheduled ? startWindowState(trip, now) : "open";
  const opensAt = new Date(tripStartWindow(trip).opensAt);
  // Later today (a trip just after midnight opens the evening before): the time; otherwise "on its day".
  const opensToday = todayInBaghdad(opensAt) === todayInBaghdad(new Date(now));
  const startHint =
    startState === "too_early"
      ? opensToday
        ? t("driver.trip.startOpensAt", { time: f.clock(opensAt) })
        : t("driver.trip.startOnItsDay")
      : startState === "too_late"
        ? t("driver.trip.startTooLate")
        : null;

  const openNavigation = () => {
    const stops = ordered.filter(
      (b) => b.booking.status === "confirmed" && !b.booking.pickedUpAt,
    );
    router.push({
      pathname: "/navigate",
      params: buildNavigateParams({
        destination: { location: trip.to.location, name: trip.to.label },
        waypoints: stops.map((b) => ({
          location: b.booking.pickup.location,
          name: personFirstName(b.rider, f.language),
        })),
        tripId: trip.id,
      }),
    });
  };

  const startTrip = () => {
    if (start.isPending) return;
    start.mutate(trip.id, {
      onSuccess: () => {
        haptic("success");
        openNavigation();
      },
      onError: (error) => {
        // The server checks the start window too (the phone's clock may be off).
        const reason =
          isServiceError(error) && error.code === "conflict"
            ? error.details?.reason
            : undefined;
        const message =
          reason === "too_early"
            ? t("driver.trip.startTooEarly")
            : reason === "too_late"
              ? t("driver.trip.startTooLate")
              : tErrors(errorCodeOf(error));
        toast.show({ message, tone: "danger" });
      },
    });
  };

  const completeTrip = async () => {
    if (complete.isPending) return;
    if (waiting.length > 0) {
      const ok = await confirm({
        title: t("driver.trip.completeConfirm.title"),
        message: t("driver.trip.completeConfirm.message", {
          count: waiting.length,
          n: f.number(waiting.length),
        }),
        confirmLabel: t("driver.trip.completeConfirm.confirm"),
      });
      if (!ok) return;
    }
    complete.mutate(trip.id, {
      onSuccess: () => {
        haptic("success");
        setRating(true);
      },
      onError: (error) =>
        toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
    });
  };

  const askCancel = async () => {
    const reason = await prompt({
      title: t("driver.trip.cancel.title"),
      message: t("driver.trip.cancel.message"),
      choices: CANCEL_REASONS.map((r) => t(`driver.trip.cancel.reasons.${r}`)),
      allowOther: true,
      placeholder: t("driver.trip.cancel.placeholder"),
      maxLength: 80,
      confirmLabel: t("driver.trip.cancel.confirm"),
      cancelLabel: t("driver.trip.cancel.keep"),
    });
    if (reason === null) return;
    cancel.mutate(
      { tripId: trip.id, reason: reason.trim() || undefined },
      {
        onSuccess: () =>
          toast.show({
            message: t("driver.trip.cancel.done"),
            tone: "neutral",
          }),
        onError: (error) =>
          toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
      },
    );
  };

  const markPickedUp = (bookingId: string) => {
    if (pickedUp.isPending) return;
    pickedUp.mutate(bookingId, {
      onSuccess: () => haptic("success"),
      onError: (error) =>
        toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
    });
  };

  const openChat = (threadId?: string) => {
    if (threadId)
      router.push({ pathname: "/chat/[threadId]", params: { threadId } });
  };

  const footer = scheduled ? (
    <View style={styles.footer}>
      <Button
        title={
          start.isPending ? t("driver.trip.starting") : t("driver.trip.start")
        }
        icon={{ name: "navigate" }}
        loading={start.isPending}
        disabled={start.isPending || startState !== "open"}
        onPress={startTrip}
        fullWidth
        testID="trip-start"
      />
      {startHint && (
        <Text
          variant="caption"
          color="textSecondary"
          align="center"
          testID="trip-start-hint"
        >
          {startHint}
        </Text>
      )}
      <Button
        title={t("driver.trip.cancel.action")}
        variant="ghost"
        onPress={() => void askCancel()}
        loading={cancel.isPending}
        fullWidth
        testID="trip-cancel"
      />
    </View>
  ) : live ? (
    <View style={styles.footer}>
      <Button
        title={
          complete.isPending
            ? t("driver.trip.completing")
            : t("driver.trip.complete")
        }
        icon={{ name: "checkmark-done" }}
        loading={complete.isPending}
        disabled={complete.isPending}
        onPress={() => void completeTrip()}
        fullWidth
        testID="trip-complete"
      />
      <Button
        title={t("driver.trip.openNav")}
        icon={{ name: "navigate-outline" }}
        variant="secondary"
        onPress={openNavigation}
        fullWidth
        testID="trip-open-nav"
      />
    </View>
  ) : trip.status === "completed" && unrated.length > 0 ? (
    <Button
      title={t("driver.trip.rate.action")}
      icon={{ name: "star" }}
      onPress={() => setRating(true)}
      fullWidth
      testID="trip-rate"
    />
  ) : undefined;

  return (
    <Screen
      scroll
      header={header}
      footer={footer}
      contentContainerStyle={styles.content}
    >
      <View style={styles.summary}>
        <StatusPill
          tone={STATUS_TONE[trip.status]}
          label={t(`driver.trip.status.${trip.status}`)}
          style={styles.statusBadge}
        />
        <TripRow trip={trip} showSeats={false} />
        <View style={styles.seatLine}>
          <SeatDots total={trip.seatsTotal} booked={trip.seatsBooked} />
          <Text
            variant="callout"
            color={left === 0 ? "textSecondary" : "success"}
            weight="600"
          >
            {left === 0
              ? t("card.full")
              : t("card.seatsLeft", { count: left, n: f.number(left) })}
          </Text>
        </View>
        {trip.repeatWeekdays && trip.repeatWeekdays.length > 0 && (
          <Text variant="caption" color="textSecondary">
            {t("driver.trip.repeats", {
              days: trip.repeatWeekdays
                .map((d) => f.weekday(d, { short: true }))
                .join(f.language === "en" ? ", " : "، "),
            })}
          </Text>
        )}
      </View>

      {trip.status === "cancelled" && (
        <Banner tone="danger" message={t("driver.trip.cancelledBanner")} />
      )}
      {trip.status === "completed" && (
        <Banner tone="success" message={t("driver.trip.completedBanner")} />
      )}

      {scheduled && (
        <Section title={t("driver.trip.requestsTitle")}>
          {requests.length === 0 ? (
            <Text variant="callout" color="textSecondary">
              {t("driver.trip.requestsEmpty")}
            </Text>
          ) : (
            <Card variant="outlined" padding="md">
              {requests.map((item, i) => (
                <View key={item.booking.id} style={styles.requestItem}>
                  {i > 0 && <Divider />}
                  <RequestRow
                    item={item}
                    testID={`request-${item.booking.id}`}
                  />
                </View>
              ))}
            </Card>
          )}
        </Section>
      )}

      <Section title={t("driver.trip.ridersTitle")}>
        {bookingsQuery.isError && !bookingsQuery.data ? (
          <DetailError
            error={bookingsQuery.error}
            onRetry={() => void bookingsQuery.refetch()}
          />
        ) : ordered.length === 0 ? (
          <EmptyState
            illustration="trips"
            title={t("driver.trip.ridersEmpty")}
            message={t("driver.trip.ridersEmptyMessage")}
            size={110}
          />
        ) : (
          <>
            {(scheduled || live) && (
              <View style={styles.orderHead}>
                <Text
                  variant="caption"
                  color="textSecondary"
                  style={styles.orderHint}
                >
                  {t("driver.trip.orderHint")}
                </Text>
                {saved.length > 0 && (
                  <Button
                    title={t("driver.trip.orderAuto")}
                    variant="ghost"
                    size="sm"
                    onPress={() => setSaved([])}
                  />
                )}
              </View>
            )}
            <Card variant="outlined" padding="md">
              {ordered.map((item, i) => (
                <View key={item.booking.id} style={styles.riderItem}>
                  {i > 0 && <Divider />}
                  <RiderRow
                    item={item}
                    index={i}
                    count={ordered.length}
                    trip={trip}
                    onMove={(delta) =>
                      setSaved(moveInOrder(order, item.booking.id, delta))
                    }
                    onPickedUp={() => markPickedUp(item.booking.id)}
                    onChat={() => openChat(item.booking.threadId)}
                    pending={
                      pickedUp.isPending &&
                      pickedUp.variables === item.booking.id
                    }
                  />
                </View>
              ))}
            </Card>
          </>
        )}
        {trip.groupThreadId && trip.status !== "cancelled" && (
          <Button
            title={t("driver.trip.groupChat")}
            icon={{ name: "chatbubbles-outline" }}
            variant="secondary"
            onPress={() => openChat(trip.groupThreadId)}
            fullWidth
            testID="trip-group-chat"
          />
        )}
      </Section>

      <RateRidersSheet
        visible={rating}
        onClose={() => setRating(false)}
        riders={unrated}
      />
    </Screen>
  );
}

interface RiderRowProps {
  item: BookingWithContext;
  index: number;
  count: number;
  trip: Trip;
  onMove: (delta: -1 | 1) => void;
  onPickedUp: () => void;
  onChat: () => void;
  pending: boolean;
}

function RiderRow({
  item,
  index,
  count,
  trip,
  onMove,
  onPickedUp,
  onChat,
  pending,
}: RiderRowProps) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const theme = useTheme();
  const { booking, rider } = item;
  const name = personName(rider, f.language);
  const done = booking.status === "completed" || !!booking.pickedUpAt;
  const canOrder = trip.status === "scheduled" || trip.status === "in_progress";
  const seatsText = t("driver.request.seats", {
    count: booking.seats,
    n: f.number(booking.seats),
  });

  return (
    <View style={styles.rider} testID={`rider-${booking.id}`}>
      <View style={styles.riderTop}>
        {canOrder && (
          <View
            style={[
              styles.position,
              {
                backgroundColor: done
                  ? theme.colors.successSoft
                  : theme.colors.primary,
              },
            ]}
          >
            {done ? (
              <Icon name="checkmark" size={16} color={theme.colors.success} />
            ) : (
              <Text
                variant="caption"
                weight="700"
                style={{ color: theme.colors.onPrimary }}
                accessibilityLabel={t("driver.trip.position", {
                  n: f.number(index + 1),
                })}
              >
                {f.number(index + 1)}
              </Text>
            )}
          </View>
        )}
        <Avatar
          name={name}
          color={rider.avatarColor}
          uri={rider.avatarUrl}
          size={44}
        />
        <View style={styles.riderInfo}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {name}
          </Text>
          <Text variant="caption" color="textSecondary" numberOfLines={2}>
            {f.join([
              seatsText,
              t("driver.trip.pickup", { place: booking.pickup.label }),
            ])}
          </Text>
        </View>
        <IconButton
          icon={{ name: "chatbubble-outline" }}
          variant="tonal"
          accessibilityLabel={t("driver.trip.chatWith", { name })}
          onPress={onChat}
          testID={`rider-chat-${booking.id}`}
        />
      </View>
      {canOrder && !done && (
        <View style={styles.riderActions}>
          <View style={styles.arrows}>
            <IconButton
              icon={{ name: "arrow-up" }}
              variant="tonal"
              accessibilityLabel={t("driver.trip.moveUp", { name })}
              disabled={index === 0}
              onPress={() => onMove(-1)}
              testID={`rider-up-${booking.id}`}
            />
            <IconButton
              icon={{ name: "arrow-down" }}
              variant="tonal"
              accessibilityLabel={t("driver.trip.moveDown", { name })}
              disabled={index === count - 1}
              onPress={() => onMove(1)}
              testID={`rider-down-${booking.id}`}
            />
          </View>
          {trip.status === "in_progress" && (
            <Button
              title={t("driver.trip.markPickedUp")}
              size="md"
              icon={{ name: "person-add-outline" }}
              loading={pending}
              onPress={onPickedUp}
              style={styles.pickedUp}
              testID={`rider-pickup-${booking.id}`}
            />
          )}
        </View>
      )}
      {done && trip.status === "in_progress" && (
        <Text variant="caption" color="success" weight="600">
          {t("driver.trip.pickedUp")}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl,
  },
  summary: { gap: spacing.sm },
  statusBadge: { alignSelf: "flex-start" },
  seatLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  footer: { gap: spacing.xxs },
  requestItem: { gap: spacing.sm, paddingVertical: spacing.xxs },
  riderItem: { gap: spacing.sm, paddingVertical: spacing.xxs },
  orderHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.xs,
  },
  orderHint: { flex: 1 },
  rider: { gap: spacing.xs },
  riderTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  riderInfo: { flex: 1, gap: 2 },
  position: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  riderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    justifyContent: "space-between",
  },
  arrows: { flexDirection: "row", gap: spacing.xs },
  pickedUp: { flexShrink: 1 },
});
