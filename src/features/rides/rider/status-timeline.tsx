import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Icon, Text } from "@/components/ui";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

import { TIMELINE_STEPS, type TimelineStep } from "./timeline";

/** Requested → Confirmed → Driver on the way → Picked up → Completed, with the current step highlighted. */
export function StatusTimeline({
  step,
}: {
  step: Exclude<TimelineStep, "cancelled" | "declined">;
}) {
  const theme = useTheme();
  const { t } = useTranslation("rides");
  return (
    <View style={styles.wrap} accessibilityRole="list">
      {TIMELINE_STEPS.map((key, index) => {
        const done = index < step || step === 4;
        const current = index === step && step !== 4;
        const last = index === TIMELINE_STEPS.length - 1;
        const circle = done
          ? theme.colors.success
          : current
            ? theme.colors.primary
            : theme.colors.surfaceAlt;
        const state = done
          ? t("status.stepDone")
          : current
            ? t("status.stepNow")
            : "";
        return (
          <View
            key={key}
            style={styles.row}
            accessible
            accessibilityLabel={[t(`status.step.${key}`), state]
              .filter(Boolean)
              .join(", ")}
          >
            <View style={styles.rail}>
              <View
                style={[
                  styles.circle,
                  {
                    backgroundColor: circle,
                    borderColor: done || current ? circle : theme.colors.border,
                  },
                  current && {
                    shadowColor: theme.colors.primary,
                    shadowOpacity: 0.35,
                    shadowRadius: 6,
                    shadowOffset: { width: 0, height: 0 },
                  },
                ]}
              >
                {done ? (
                  <Icon
                    name="checkmark"
                    size={14}
                    color={theme.colors.onPrimary}
                  />
                ) : current ? (
                  <View
                    style={[
                      styles.core,
                      { backgroundColor: theme.colors.onPrimary },
                    ]}
                  />
                ) : null}
              </View>
              {!last && (
                <View
                  style={[
                    styles.line,
                    {
                      backgroundColor:
                        index < step || step === 4
                          ? theme.colors.success
                          : theme.colors.border,
                    },
                  ]}
                />
              )}
            </View>
            <View style={styles.text}>
              <Text
                variant="bodyStrong"
                color={current || done ? "text" : "textTertiary"}
              >
                {t(`status.step.${key}`)}
              </Text>
              {current && (
                <Text variant="callout" color="textSecondary">
                  {t(`status.stepHint.${key}`)}
                </Text>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 0 },
  row: { flexDirection: "row", gap: spacing.sm, minHeight: 44 },
  rail: { alignItems: "center", width: 24 },
  circle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  core: { width: 8, height: 8, borderRadius: 4 },
  line: { width: 2, flex: 1, minHeight: 16 },
  text: { flex: 1, paddingBottom: spacing.sm, paddingTop: 1, gap: 2 },
});
