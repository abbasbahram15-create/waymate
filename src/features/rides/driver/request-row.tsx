import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  Button,
  errorCodeOf,
  Rating,
  Text,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useRespondToBooking } from "@/services/queries";
import type { BookingWithContext } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";
import { distanceM } from "@/utils/geo";

import { personName } from "../shared/person";

export interface RequestRowProps {
  item: BookingWithContext;
  testID?: string;
}

/** Distance from the closest of the driver's base areas to the request's pickup (null when unknown). */
export function nearestBaseDistanceM({
  booking,
  driver,
}: Pick<BookingWithContext, "booking" | "driver">): number | null {
  if (driver.bases.length === 0) return null;
  return Math.min(
    ...driver.bases.map((base) =>
      distanceM(base.approxCenter, booking.pickup.location),
    ),
  );
}

/** One rider request: who, how many seats, where, and Accept / Decline (Accept is off when the trip can't fit them). */
export function RequestRow({ item, testID }: RequestRowProps) {
  const { booking, trip, rider } = item;
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const f = useFormat();
  const theme = useTheme();
  const toast = useToast();
  const respond = useRespondToBooking();

  const name = personName(rider, f.language);
  const left = Math.max(0, trip.seatsTotal - trip.seatsBooked);
  const fits = booking.seats <= left;
  const seatsText = t("driver.request.seats", {
    count: booking.seats,
    n: f.number(booking.seats),
  });
  const pickup = t("driver.request.pickupNear", {
    place: booking.pickup.label,
  });

  const baseDistance = nearestBaseDistanceM(item);
  const fromBase =
    baseDistance == null
      ? null
      : t("driver.request.fromBase", {
          distance: f.distance(baseDistance, { approximate: true }),
        });

  const answer = (accept: boolean) => {
    if (respond.isPending) return;
    respond.mutate(
      { bookingId: booking.id, accept },
      {
        onSuccess: () =>
          toast.show({
            message: accept
              ? t("driver.request.accepted", { name })
              : t("driver.request.declined"),
            tone: accept ? "success" : "neutral",
          }),
        onError: (error) =>
          toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
      },
    );
  };

  return (
    <View style={styles.wrap} testID={testID} accessible={false}>
      <View
        style={styles.top}
        accessible
        accessibilityLabel={t("driver.request.a11y", {
          name,
          seats: seatsText,
          pickup,
        })}
      >
        <Avatar
          name={name}
          color={rider.avatarColor}
          uri={rider.avatarUrl}
          size={44}
        />
        <View style={styles.info}>
          <View style={styles.nameRow}>
            <Text variant="bodyStrong" numberOfLines={1} style={styles.name}>
              {name}
            </Text>
            {rider.rating != null && <Rating value={rider.rating} size="sm" />}
          </View>
          <Text variant="caption" color="textSecondary" numberOfLines={2}>
            {f.join([seatsText, pickup, fromBase])}
          </Text>
        </View>
      </View>
      {booking.note ? (
        <Text variant="caption" color="textSecondary" numberOfLines={3}>
          {t("driver.request.noteLabel", { note: booking.note })}
        </Text>
      ) : null}
      {!fits && (
        <Text
          variant="caption"
          style={{ color: theme.colors.warning }}
          weight="600"
        >
          {left === 0
            ? t("driver.request.full")
            : t("driver.request.tooMany", { count: left, n: f.number(left) })}
        </Text>
      )}
      <View style={styles.actions}>
        <Button
          title={t("driver.request.decline")}
          variant="secondary"
          size="md"
          disabled={respond.isPending}
          onPress={() => answer(false)}
          style={styles.action}
          fullWidth
          testID={testID ? `${testID}-decline` : undefined}
        />
        <Button
          title={t("driver.request.accept")}
          size="md"
          disabled={respond.isPending || !fits}
          loading={respond.isPending && respond.variables?.accept === true}
          onPress={() => answer(true)}
          style={styles.action}
          fullWidth
          testID={testID ? `${testID}-accept` : undefined}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  top: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  info: { flex: 1, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  name: { flexShrink: 1 },
  actions: { flexDirection: "row", gap: spacing.xs, marginTop: spacing.xxs },
  action: { flex: 1 },
});
