import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";

import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Screen,
  ScreenHeader,
  Skeleton,
  Stepper,
  Text,
  TextField,
  errorCodeOf,
  useToast,
} from "@/components/ui";
import { PRIVACY_GRID_M } from "@/config/app";
import { useFormat } from "@/i18n/format";
import { useCurrentPosition } from "@/services/location";
import {
  useMyDriverProfile,
  usePostTrip,
  useReverseGeocode,
} from "@/services/queries";
import type { DriverProfile, Trip, TripEndpoint } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";
import { haptic } from "@/utils/haptics";
import { snapToGrid } from "@/utils/privacy";
import { addDays, todayInBaghdad, WEEKDAYS_SAT_FIRST } from "@/utils/time";

import { TripRow } from "../shared/trip-row";
import { PlacePickerSheet } from "./place-picker-sheet";
import {
  departureOptions,
  emptyTripForm,
  FLEX_OPTIONS,
  NOTE_MAX,
  templates,
  toNewTrip,
  validateTripForm,
  type TripForm,
  type TripFormErrorKey,
  type TripFormField,
} from "./post-trip-form";

const QUICK_TIMES = [
  "06:30",
  "07:00",
  "07:30",
  "08:00",
  "16:00",
  "16:30",
  "17:00",
] as const;

export function PostTripScreen({ template }: { template?: string }) {
  const { t } = useTranslation("rides");
  const mine = useMyDriverProfile();
  const header = (
    <ScreenHeader
      back={() => router.back()}
      title={t("driver.postTrip.title")}
    />
  );

  if (mine.isPending) {
    return (
      <Screen header={header}>
        <View style={styles.skeleton}>
          <Skeleton height={48} radius={12} />
          <Skeleton height={48} radius={12} />
          <Skeleton height={120} radius={16} />
        </View>
      </Screen>
    );
  }
  if (mine.isError && !mine.data) {
    return (
      <Screen header={header}>
        <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />
      </Screen>
    );
  }
  if (!mine.data) {
    return (
      <Screen header={header}>
        <EmptyState
          illustration="verified"
          title={t("driver.postTrip.needProfile")}
          action={{
            label: t("driver.postTrip.setupAction"),
            onPress: () => router.replace("/driver/setup"),
          }}
        />
      </Screen>
    );
  }
  return <TripFormView profile={mine.data.profile} template={template} />;
}

function initialForm(
  profile: DriverProfile,
  template: string | undefined,
  now: Date,
): TripForm {
  if (template === "morning")
    return (
      templates.morningFromHome(profile, now) ??
      emptyTripForm(now, profile.vehicle.seats)
    );
  if (template === "evening")
    return (
      templates.eveningFromWork(profile, now) ??
      emptyTripForm(now, profile.vehicle.seats)
    );
  return emptyTripForm(now, Math.min(profile.vehicle.seats, 4));
}

function sameEndpoint(a: TripEndpoint | null, b: TripEndpoint | null) {
  return (
    !!a &&
    !!b &&
    a.location.latitude === b.location.latitude &&
    a.location.longitude === b.location.longitude &&
    a.baseKind === b.baseKind
  );
}

function TripFormView({
  profile,
  template,
}: {
  profile: DriverProfile;
  template?: string;
}) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const f = useFormat();
  const theme = useTheme();
  const toast = useToast();
  const post = usePostTrip();
  const fix = useCurrentPosition();
  const [now] = useState(() => new Date());
  const [form, setForm] = useState<TripForm>(() =>
    initialForm(profile, template, now),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const [moreTimes, setMoreTimes] = useState(false);

  const home = profile.bases.find((b) => b.kind === "home");
  const work = profile.bases.find((b) => b.kind === "work");
  const homeEnd: TripEndpoint | null = home
    ? { label: home.areaName, location: home.approxCenter, baseKind: "home" }
    : null;
  const workEnd: TripEndpoint | null = work
    ? { label: work.areaName, location: work.approxCenter, baseKind: "work" }
    : null;
  const snapped = snapToGrid(fix.coords, PRIVACY_GRID_M.driverBase);
  const here = useReverseGeocode(snapped);
  const currentEnd: TripEndpoint = {
    label: here.data?.name ?? t("driver.postTrip.currentLabel"),
    location: snapped,
  };

  const update = (patch: Partial<TripForm>) =>
    setForm((s) => ({ ...s, ...patch }));
  const errors = showErrors
    ? validateTripForm(form, profile.vehicle.seats, new Date())
    : {};
  const errorText = (field: TripFormField) => {
    const key: TripFormErrorKey | undefined = errors[field];
    return key ? (
      <Text
        variant="caption"
        style={{ color: theme.colors.danger }}
        accessibilityRole="alert"
      >
        {t(key)}
      </Text>
    ) : null;
  };

  const dates = Array.from({ length: 8 }, (_, i) =>
    addDays(todayInBaghdad(now), i),
  );
  const options = departureOptions(form.date, now);
  const quick = QUICK_TIMES.filter((time) => options.includes(time));
  const shown =
    form.departureTime && !quick.some((q) => q === form.departureTime)
      ? [form.departureTime, ...quick]
      : quick;

  const preview: Trip | null =
    form.departureTime && form.from && form.to
      ? {
          id: "preview",
          driverId: profile.userId,
          date: form.date,
          departureTime: form.departureTime,
          flexMinutes: form.flexMinutes,
          from: form.from,
          to: form.to,
          seatsTotal: form.seatsTotal,
          seatsBooked: 0,
          status: "scheduled",
          note: form.note || undefined,
          createdAt: now.toISOString(),
        }
      : null;

  const submit = () => {
    if (post.isPending) return;
    const found = validateTripForm(form, profile.vehicle.seats, new Date());
    const input = toNewTrip(form);
    if (Object.keys(found).length > 0 || !input) {
      setShowErrors(true);
      haptic("warning");
      return;
    }
    post.mutate(input, {
      onSuccess: (trip) => {
        haptic("success");
        toast.show({ message: t("driver.postTrip.posted"), tone: "success" });
        router.replace({
          pathname: "/driver/trips/[id]",
          params: { id: trip.id },
        });
      },
      onError: (error) =>
        toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
    });
  };

  const endpointChips = (field: "from" | "to") => {
    const value = form[field];
    const set = (endpoint: TripEndpoint) => update({ [field]: endpoint });
    return (
      <View style={styles.chips}>
        {homeEnd && (
          <Chip
            label={t("driver.postTrip.home")}
            icon={{ name: "home-outline" }}
            selected={sameEndpoint(value, homeEnd)}
            onPress={() => set(homeEnd)}
            testID={`${field}-home`}
          />
        )}
        {workEnd && (
          <Chip
            label={t("driver.postTrip.work")}
            icon={{ name: "briefcase-outline" }}
            selected={sameEndpoint(value, workEnd)}
            onPress={() => set(workEnd)}
            testID={`${field}-work`}
          />
        )}
        {field === "from" && (
          <Chip
            label={t("driver.postTrip.current")}
            icon={{ name: "locate-outline" }}
            selected={sameEndpoint(value, currentEnd)}
            onPress={() => set(currentEnd)}
            testID="from-current"
          />
        )}
        <Chip
          label={t("driver.postTrip.other")}
          icon={{ name: "search-outline" }}
          selected={
            !!value &&
            !sameEndpoint(value, homeEnd) &&
            !sameEndpoint(value, workEnd) &&
            !sameEndpoint(value, currentEnd)
          }
          onPress={() => setPicker(field)}
          testID={`${field}-other`}
        />
      </View>
    );
  };

  return (
    <Screen
      scroll
      keyboardAvoiding
      header={
        <ScreenHeader
          back={() => router.back()}
          title={t("driver.postTrip.title")}
        />
      }
      footer={
        <Button
          title={
            post.isPending
              ? t("driver.postTrip.posting")
              : t("driver.postTrip.submit")
          }
          icon={{ name: "add-circle" }}
          loading={post.isPending}
          disabled={post.isPending}
          onPress={submit}
          fullWidth
          testID="post-trip-submit"
        />
      }
      contentContainerStyle={styles.content}
    >
      {homeEnd && workEnd && (
        <View style={styles.block}>
          <Text variant="caption" color="textSecondary">
            {t("driver.postTrip.templates")}
          </Text>
          <View style={styles.chips}>
            <Chip
              label={t("driver.postTrip.morning")}
              icon={{ name: "sunny-outline" }}
              onPress={() => setForm(initialForm(profile, "morning", now))}
              testID="template-morning"
            />
            <Chip
              label={t("driver.postTrip.evening")}
              icon={{ name: "moon-outline" }}
              onPress={() => setForm(initialForm(profile, "evening", now))}
              testID="template-evening"
            />
          </View>
        </View>
      )}

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.date")}</Text>
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.chips, styles.dateChips]}
          >
            {dates.map((date) => (
              <Chip
                key={date}
                label={f.dayLabel(date, now)}
                selected={form.date === date}
                onPress={() =>
                  update({
                    date,
                    departureTime: departureOptions(date, now).includes(
                      form.departureTime ?? "",
                    )
                      ? form.departureTime
                      : null,
                  })
                }
                testID={`date-${date}`}
              />
            ))}
          </ScrollView>
          {/* Edge fade on the reading-end side: the row scrolls, and this tells the rider so. */}
          <LinearGradient
            pointerEvents="none"
            colors={[`${theme.colors.bg}00`, theme.colors.bg]}
            start={{ x: theme.isRTL ? 1 : 0, y: 0 }}
            end={{ x: theme.isRTL ? 0 : 1, y: 0 }}
            style={styles.dateFade}
          />
        </View>
        {errorText("date")}
      </View>

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.time")}</Text>
        {options.length === 0 ? (
          <Text variant="callout" color="textSecondary">
            {t("driver.postTrip.noTimes")}
          </Text>
        ) : (
          <View style={styles.chips}>
            {shown.map((time) => (
              <Chip
                key={time}
                label={f.tripTime(time)}
                selected={form.departureTime === time}
                onPress={() => update({ departureTime: time })}
                testID={`time-${time}`}
              />
            ))}
            <Chip
              label={t("driver.postTrip.moreTimes")}
              icon={{ name: moreTimes ? "chevron-up" : "time-outline" }}
              onPress={() => setMoreTimes((m) => !m)}
              testID="time-more"
            />
          </View>
        )}
        {moreTimes && (
          <View
            style={[
              styles.chips,
              styles.timeGrid,
              {
                backgroundColor: theme.colors.surfaceAlt,
                borderRadius: theme.radius.md,
              },
            ]}
          >
            {options.map((time) => (
              <Chip
                key={time}
                size="sm"
                label={f.tripTime(time)}
                selected={form.departureTime === time}
                onPress={() => update({ departureTime: time })}
              />
            ))}
          </View>
        )}
        {errorText("time")}
      </View>

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.flex")}</Text>
        <View style={styles.chips}>
          {FLEX_OPTIONS.map((n) => (
            <Chip
              key={n}
              label={
                n === 0
                  ? t("driver.postTrip.flexNone")
                  : t("driver.postTrip.flexOption", { n: f.number(n) })
              }
              selected={form.flexMinutes === n}
              onPress={() => update({ flexMinutes: n })}
              testID={`flex-${n}`}
            />
          ))}
        </View>
      </View>

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.from")}</Text>
        {endpointChips("from")}
        {form.from && (
          <Text variant="callout" color="textSecondary">
            {form.from.label}
          </Text>
        )}
        {errorText("from")}
      </View>
      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.to")}</Text>
        {endpointChips("to")}
        {form.to && (
          <Text variant="callout" color="textSecondary">
            {form.to.label}
          </Text>
        )}
        {errorText("to")}
      </View>

      <View style={styles.block}>
        <Stepper
          value={Math.min(form.seatsTotal, profile.vehicle.seats)}
          min={1}
          max={profile.vehicle.seats}
          onChange={(seatsTotal) => update({ seatsTotal })}
          label={t("driver.postTrip.seats")}
          testID="post-seats"
        />
        {errorText("seats")}
      </View>

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.repeat")}</Text>
        <View style={styles.chips}>
          {WEEKDAYS_SAT_FIRST.map((day) => {
            const on = form.repeatWeekdays.includes(day);
            return (
              <Chip
                key={day}
                label={f.weekday(day, { short: true })}
                selected={on}
                onPress={() =>
                  update({
                    repeatWeekdays: on
                      ? form.repeatWeekdays.filter((d) => d !== day)
                      : [...form.repeatWeekdays, day],
                  })
                }
                testID={`repeat-${day}`}
              />
            );
          })}
        </View>
        <Text variant="caption" color="textSecondary">
          {t("driver.postTrip.repeatHelp")}
        </Text>
      </View>

      <TextField
        label={t("driver.postTrip.note")}
        placeholder={t("driver.postTrip.notePlaceholder")}
        value={form.note}
        onChangeText={(note) => update({ note })}
        maxLength={NOTE_MAX}
        counter
        multiline
        error={errors.note ? t(errors.note) : null}
        testID="post-note"
      />

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.postTrip.previewTitle")}</Text>
        <Card variant="filled" padding="sm" testID="post-preview">
          {preview ? (
            <TripRow trip={preview} />
          ) : (
            <Text
              variant="callout"
              color="textSecondary"
              style={styles.previewEmpty}
            >
              {t("driver.postTrip.previewEmpty")}
            </Text>
          )}
        </Card>
      </View>

      {showErrors && Object.keys(errors).length > 0 && (
        <Banner
          tone="danger"
          message={t(Object.values(errors)[0] as TripFormErrorKey)}
        />
      )}

      <PlacePickerSheet
        visible={picker !== null}
        onClose={() => setPicker(null)}
        title={
          picker === "from"
            ? t("driver.postTrip.from")
            : t("driver.postTrip.to")
        }
        onPick={(endpoint) => picker && update({ [picker]: endpoint })}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl,
  },
  skeleton: { gap: spacing.md, paddingTop: spacing.md },
  block: { gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  dateChips: { paddingEnd: spacing.xl },
  dateFade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    end: 0,
    width: spacing.xl,
  },
  timeGrid: { padding: spacing.sm },
  previewEmpty: { padding: spacing.xs },
});
