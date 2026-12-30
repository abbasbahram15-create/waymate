import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Button,
  ErrorState,
  Illustration,
  ProgressBar,
  Screen,
  ScreenHeader,
  Skeleton,
  Text,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { isServiceError, type MyDriverProfile } from "@/services/contracts";
import {
  useMyDriverProfile,
  useSubmitVerification,
  useUpsertDriverProfile,
} from "@/services/queries";
import { carColors, spacing, type CarColorName } from "@/theme/tokens";
import { haptic } from "@/utils/haptics";

import { StatusPill } from "../../shared/status-pill";

import {
  advance,
  docList,
  goBack,
  initialSetup,
  SETUP_STEP_COUNT,
  stepErrors,
  toProfileInput,
  type SetupState,
  type SetupStep,
} from "./setup-state";
import { StepBases } from "./step-bases";
import { StepCar } from "./step-car";
import { StepDocuments } from "./step-documents";
import { StepReview } from "./step-review";

/** Starts from what the backend already knows (a rejected driver edits and resends instead of starting over). */
export function setupFromProfile(mine: MyDriverProfile): SetupState {
  const { vehicle } = mine.profile;
  const home = mine.privateBases.find((b) => b.kind === "home")?.exact ?? null;
  const work = mine.privateBases.find((b) => b.kind === "work")?.exact ?? null;
  const province =
    vehicle.plate?.split(" ")[0] ?? mine.plate.split(" ")[0] ?? "";
  const number = (mine.plate || vehicle.plate || "")
    .split(" ")
    .slice(1)
    .join("");
  return {
    ...initialSetup(),
    step: 2,
    make: vehicle.make,
    model: vehicle.model,
    color:
      (Object.keys(carColors) as CarColorName[]).find(
        (c) => c === vehicle.color.toLowerCase(),
      ) ?? null,
    year: vehicle.year ? String(vehicle.year) : "",
    province,
    plateNumber: number,
    seats: vehicle.seats,
    airConditioning: vehicle.hasAirConditioning,
    home,
    work,
  };
}

export function SetupScreen() {
  const mine = useMyDriverProfile();
  const { t } = useTranslation("rides");

  if (mine.isPending) {
    return (
      <Screen
        header={
          <ScreenHeader
            back={() => router.back()}
            title={t("driver.setup.title")}
          />
        }
      >
        <View style={styles.skeleton}>
          <Skeleton height={8} radius={4} />
          <Skeleton height={56} radius={12} />
          <Skeleton height={56} radius={12} />
          <Skeleton height={120} radius={16} />
        </View>
      </Screen>
    );
  }
  if (mine.isError && !mine.data) {
    return (
      <Screen
        header={
          <ScreenHeader
            back={() => router.back()}
            title={t("driver.setup.title")}
          />
        }
      >
        <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />
      </Screen>
    );
  }
  const status = mine.data?.profile.verification;
  if (mine.data && (status === "pending" || status === "verified"))
    return <DoneView />;
  return (
    <Wizard
      key={mine.data ? "again" : "new"}
      initial={mine.data ? setupFromProfile(mine.data) : initialSetup()}
    />
  );
}

function Wizard({ initial }: { initial: SetupState }) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const toast = useToast();
  const upsert = useUpsertDriverProfile();
  const submit = useSubmitVerification();
  const [state, setState] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<"plate" | "failed" | null>(null);
  const [sent, setSent] = useState(false);
  const busy = upsert.isPending || submit.isPending;

  const update = (patch: Partial<SetupState>) =>
    setState((s) => ({ ...s, ...patch }));
  const stepLabels = [
    t("driver.setup.steps.car"),
    t("driver.setup.steps.bases"),
    t("driver.setup.steps.docs"),
    t("driver.setup.steps.review"),
  ];

  const next = () => {
    if (stepErrors(state.step, state).length > 0) {
      setShowErrors(true);
      haptic("warning");
      return;
    }
    setShowErrors(false);
    haptic("selection");
    setState((s) => advance(s));
  };
  const back = () => {
    if (state.step === 0) router.back();
    else {
      setShowErrors(false);
      setState((s) => goBack(s));
    }
  };

  const send = async () => {
    const input = toProfileInput(state);
    if (!input || busy) return;
    setError(null);
    try {
      await upsert.mutateAsync(input);
      await submit.mutateAsync(docList(state));
      haptic("success");
      setSent(true);
    } catch (e) {
      if (
        isServiceError(e) &&
        e.code === "conflict" &&
        String(e.details?.field ?? "").includes("plate")
      )
        setError("plate");
      else setError("failed");
      toast.show({ message: t("driver.setup.review.failed"), tone: "danger" });
    }
  };

  if (sent) return <DoneView />;

  const last = state.step === 3;
  return (
    <Screen
      scroll
      keyboardAvoiding
      header={<ScreenHeader back={back} title={t("driver.setup.title")} />}
      footer={
        <View style={styles.footer}>
          {last ? (
            <Button
              title={
                busy ? t("driver.setup.sending") : t("driver.setup.submit")
              }
              icon={{ name: "paper-plane" }}
              iconFlipInRTL
              loading={busy}
              disabled={busy}
              onPress={() => void send()}
              fullWidth
              testID="setup-submit"
            />
          ) : (
            <Button
              title={t("driver.setup.next")}
              onPress={next}
              fullWidth
              testID="setup-next"
            />
          )}
        </View>
      }
      contentContainerStyle={styles.content}
    >
      <View
        style={styles.progress}
        accessible
        accessibilityLabel={t("driver.setup.progress", {
          current: f.number(state.step + 1),
          total: f.number(SETUP_STEP_COUNT),
        })}
      >
        <ProgressBar
          value={(state.step + 1) / SETUP_STEP_COUNT}
          accessibilityLabel={t("driver.setup.title")}
        />
        <View style={styles.progressText}>
          <Text variant="caption" color="textSecondary">
            {t("driver.setup.progress", {
              current: f.number(state.step + 1),
              total: f.number(SETUP_STEP_COUNT),
            })}
          </Text>
          <Text variant="caption" weight="700">
            {stepLabels[state.step]}
          </Text>
        </View>
      </View>
      <Text variant="title" accessibilityRole="header">
        {stepTitle(state.step, t)}
      </Text>

      {state.step === 0 && (
        <StepCar state={state} update={update} showErrors={showErrors} />
      )}
      {state.step === 1 && (
        <StepBases state={state} update={update} showErrors={showErrors} />
      )}
      {state.step === 2 && (
        <StepDocuments state={state} update={update} showErrors={showErrors} />
      )}
      {state.step === 3 && (
        <StepReview
          state={state}
          goTo={(step: SetupStep) => setState((s) => ({ ...s, step }))}
          error={error}
        />
      )}
    </Screen>
  );
}

function stepTitle(
  step: SetupStep,
  t: (
    key:
      | "driver.setup.car.title"
      | "driver.setup.bases.title"
      | "driver.setup.docs.title"
      | "driver.setup.review.title",
  ) => string,
): string {
  return t(
    [
      "driver.setup.car.title",
      "driver.setup.bases.title",
      "driver.setup.docs.title",
      "driver.setup.review.title",
    ][step] as "driver.setup.car.title",
  );
}

/** Pending (checking, refreshed every few seconds) then a restrained "Verified" confirmation. */
function DoneView() {
  const { t } = useTranslation("rides");
  const mine = useMyDriverProfile();
  const status = mine.data?.profile.verification;
  const verified = status === "verified";
  const refetch = mine.refetch;

  useEffect(() => {
    if (verified) {
      haptic("success");
      return;
    }
    const id = setInterval(() => void refetch(), 2000);
    return () => clearInterval(id);
  }, [verified, refetch]);

  return (
    <Screen
      header={
        <ScreenHeader
          back={() => router.replace("/rides")}
          title={t("driver.setup.title")}
        />
      }
      footer={
        <View style={styles.footer}>
          {verified && (
            <Button
              title={t("driver.setup.done.post")}
              icon={{ name: "add-circle" }}
              fullWidth
              onPress={() => router.replace("/driver/post-trip")}
              testID="setup-post-first"
            />
          )}
          <Button
            title={t("driver.setup.done.later")}
            variant={verified ? "secondary" : "primary"}
            fullWidth
            onPress={() => router.replace("/rides")}
            testID="setup-done-home"
          />
        </View>
      }
      contentContainerStyle={styles.done}
    >
      <Illustration name="verified" size={170} />
      {verified ? (
        <View style={styles.doneText} testID="setup-verified">
          <StatusPill tone="success" label={t("verified.badge")} />
          <Text variant="title" align="center" accessibilityRole="header">
            {t("driver.setup.done.verifiedTitle")}
          </Text>
          <Text variant="body" color="textSecondary" align="center">
            {t("driver.setup.done.verifiedMessage")}
          </Text>
        </View>
      ) : (
        <View style={styles.doneText} testID="setup-pending">
          <StatusPill tone="primary" label={t("driver.setup.done.checking")} />
          <Text variant="title" align="center" accessibilityRole="header">
            {t("driver.setup.done.pendingTitle")}
          </Text>
          <Text variant="body" color="textSecondary" align="center">
            {t("driver.setup.done.pendingMessage")}
          </Text>
        </View>
      )}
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
  progress: { gap: spacing.xs },
  progressText: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  footer: { gap: spacing.xs },
  done: { alignItems: "center", gap: spacing.xl, paddingTop: spacing.xxl },
  doneText: { alignItems: "center", gap: spacing.sm },
});
