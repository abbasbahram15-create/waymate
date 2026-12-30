import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  Banner,
  Button,
  Card,
  Chip,
  errorCodeOf,
  Illustration,
  Screen,
  ScreenHeader,
  Stepper,
  Text,
  TextField,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useCurrentPosition } from "@/services/location";
import {
  useDriver,
  useMe,
  useRequestBooking,
  useReverseGeocode,
  useTrip,
} from "@/services/queries";
import { isServiceError } from "@/services/contracts";
import type { Booking, LatLng } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

import { personName } from "../shared/person";
import { PriceNote } from "../shared/price-note";
import { TripRow } from "../shared/trip-row";
import { DetailError, DetailSkeleton, Section } from "./detail-parts";
import { PickupMap } from "./pickup-map";

const NOTE_MAX = 140;

export function BookScreen({ tripId }: { tripId: string }) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const f = useFormat();
  const toast = useToast();
  const me = useMe();
  const fix = useCurrentPosition();
  const tripQuery = useTrip(tripId);
  const trip = tripQuery.data;
  const driverQuery = useDriver(trip?.driverId);
  const request = useRequestBooking();

  const home = me.data?.homePlace?.location ?? null;
  const defaultPoint: LatLng =
    fix.source === "default" && home ? home : fix.coords;
  const [pin, setPin] = useState<LatLng | null>(null);
  const [seats, setSeats] = useState(1);
  const [dropoff, setDropoff] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<Booking | null>(null);
  const [problem, setProblem] = useState<
    | { kind: "seats"; left: number }
    | { kind: "conflict"; bookingId?: string }
    | null
  >(null);

  const pickup = pin ?? defaultPoint;
  const place = useReverseGeocode(pickup);
  const label = place.data?.name ?? t("booking.pinLabel");
  const seatsLeft = trip ? Math.max(1, trip.seatsTotal - trip.seatsBooked) : 1;
  const seatCount = Math.min(seats, seatsLeft);
  const name = driverQuery.data
    ? personName(driverQuery.data.profile, f.language)
    : "";

  const send = () => {
    if (!trip || request.isPending) return;
    setProblem(null);
    request.mutate(
      {
        tripId: trip.id,
        seats: seatCount,
        pickup: { label, location: pickup },
        dropoff: dropoff.trim() ? { label: dropoff.trim() } : undefined,
        note: note.trim() || undefined,
      },
      {
        onSuccess: (booking) => setSent(booking),
        onError: (error) => {
          if (isServiceError(error) && error.code === "seats_unavailable") {
            const left = Number(error.details?.seatsLeft ?? 0);
            setProblem({ kind: "seats", left });
            setSeats(Math.max(1, left));
          } else if (isServiceError(error) && error.code === "conflict") {
            const id = error.details?.bookingId;
            setProblem({
              kind: "conflict",
              bookingId: typeof id === "string" ? id : undefined,
            });
          } else {
            toast.show({
              message: tErrors(errorCodeOf(error)),
              tone: "danger",
            });
          }
        },
      },
    );
  };

  if (sent && trip) {
    return (
      <SentView booking={sent} driverName={name} driverId={trip.driverId} />
    );
  }

  return (
    <Screen
      scroll
      keyboardAvoiding
      header={
        <ScreenHeader back={() => router.back()} title={t("booking.title")} />
      }
      footer={
        trip ? (
          <Button
            title={request.isPending ? t("booking.sending") : t("booking.send")}
            icon={{ name: "paper-plane" }}
            iconFlipInRTL
            loading={request.isPending}
            disabled={request.isPending || problem?.kind === "conflict"}
            onPress={send}
            fullWidth
            testID="book-send"
          />
        ) : undefined
      }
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
          <TripRow trip={trip} showSeats={false} />

          {problem?.kind === "seats" && (
            <Banner
              tone="warning"
              message={t("booking.seatsGone", {
                count: problem.left,
                n: f.number(problem.left),
              })}
            />
          )}
          {problem?.kind === "conflict" && (
            <Banner
              tone="warning"
              message={t("booking.alreadyRequested")}
              action={
                problem.bookingId
                  ? {
                      label: t("booking.viewBooking"),
                      onPress: () =>
                        router.replace({
                          pathname: "/bookings/[id]",
                          params: { id: problem.bookingId as string },
                        }),
                    }
                  : undefined
              }
            />
          )}

          <View style={styles.seatsBlock}>
            <Stepper
              value={seatCount}
              min={1}
              max={seatsLeft}
              onChange={setSeats}
              label={t("booking.seats")}
              testID="book-seats"
            />
            <Text variant="caption" color="textSecondary">
              {t("booking.seatsLeft", {
                count: seatsLeft,
                n: f.number(seatsLeft),
              })}
            </Text>
          </View>

          <Section title={t("booking.pickup")}>
            <View style={styles.chips}>
              <Chip
                label={t("booking.useMyLocation")}
                icon={{ name: "locate-outline" }}
                selected={pin === null && !(fix.source === "default" && home)}
                onPress={() => setPin(fix.coords)}
              />
              {home && (
                <Chip
                  label={t("booking.useHome")}
                  icon={{ name: "home-outline" }}
                  onPress={() => setPin(home)}
                />
              )}
            </View>
            <PickupMap pickup={pickup} onPick={setPin} />
            <View style={styles.place}>
              <Text
                variant="bodyStrong"
                numberOfLines={2}
                style={styles.placeText}
              >
                {place.isPending ? t("booking.locating") : label}
              </Text>
            </View>
            <Text variant="caption" color="textSecondary">
              {t("booking.pickupHelp")}
            </Text>
            <Banner
              tone="primary"
              icon={{ name: "lock-closed-outline" }}
              message={t("booking.privacy")}
            />
          </Section>

          <TextField
            label={t("booking.dropoff")}
            placeholder={t("booking.dropoffPlaceholder")}
            value={dropoff}
            onChangeText={setDropoff}
            maxLength={80}
          />
          <TextField
            label={t("booking.note")}
            placeholder={t("booking.notePlaceholder")}
            value={note}
            onChangeText={setNote}
            maxLength={NOTE_MAX}
            counter
            multiline
          />
          <PriceNote variant="card" />
        </>
      )}
    </Screen>
  );
}

function SentView({
  booking,
  driverName,
  driverId,
}: {
  booking: Booking;
  driverName: string;
  driverId: string;
}) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const theme = useTheme();
  const toast = useToast();
  const driver = useDriver(driverId);
  const steps = [t("booking.next1"), t("booking.next2"), t("booking.next3")];
  const f = useFormat();

  const openChat = () => {
    if (booking.threadId)
      router.replace({
        pathname: "/chat/[threadId]",
        params: { threadId: booking.threadId },
      });
    else toast.show({ message: tErrors("unknown"), tone: "danger" });
  };

  return (
    <Screen
      scroll
      header={
        <ScreenHeader back={() => router.back()} title={t("booking.title")} />
      }
      footer={
        <View style={styles.footerStack}>
          <Button
            title={t("booking.openChat")}
            icon={{ name: "chatbubble-ellipses" }}
            fullWidth
            onPress={openChat}
            testID="book-open-chat"
          />
          <Button
            title={t("booking.viewBooking")}
            variant="secondary"
            fullWidth
            onPress={() =>
              router.replace({
                pathname: "/bookings/[id]",
                params: { id: booking.id },
              })
            }
            testID="book-view-booking"
          />
        </View>
      }
      contentContainerStyle={styles.sentContent}
    >
      <Illustration name="verified" size={150} />
      <View style={styles.sentHead}>
        {driver.data && (
          <Avatar
            name={personName(driver.data.profile, f.language)}
            color={driver.data.profile.avatarColor}
            uri={driver.data.profile.avatarUrl}
            size={56}
          />
        )}
        <Text variant="title" align="center" accessibilityRole="header">
          {t("booking.successTitle", { name: driverName })}
        </Text>
        <Text variant="body" color="textSecondary" align="center">
          {t("booking.successMessage", { name: driverName })}
        </Text>
      </View>
      <Card variant="filled" padding="md">
        <View style={styles.steps}>
          {steps.map((text, i) => (
            <View key={i} style={styles.step}>
              <View
                style={[
                  styles.stepNumber,
                  { backgroundColor: theme.colors.primary },
                ]}
              >
                <Text
                  variant="caption"
                  weight="700"
                  style={{ color: theme.colors.onPrimary }}
                >
                  {f.number(i + 1)}
                </Text>
              </View>
              <Text variant="callout" style={styles.stepText}>
                {text}
              </Text>
            </View>
          ))}
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, paddingTop: spacing.sm },
  seatsBlock: { gap: spacing.xs },
  chips: { flexDirection: "row", gap: spacing.xs, flexWrap: "wrap" },
  place: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  placeText: { flex: 1 },
  footerStack: { gap: spacing.xs },
  sentContent: {
    alignItems: "center",
    gap: spacing.lg,
    paddingTop: spacing.md,
  },
  sentHead: { alignItems: "center", gap: spacing.xs },
  steps: { gap: spacing.sm },
  step: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  stepText: { flex: 1 },
});
