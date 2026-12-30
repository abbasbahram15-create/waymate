import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Banner, Button, Card, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { spacing } from "@/theme/tokens";

import { colorName } from "../../shared/vehicle";
import { PriceNote } from "../../shared/price-note";
import {
  REQUIRED_DOCS,
  normalizePlate,
  type SetupState,
  type SetupStep,
} from "./setup-state";

export interface StepReviewProps {
  state: SetupState;
  goTo: (step: SetupStep) => void;
  error: "plate" | "failed" | null;
}

export function StepReview({ state, goTo, error }: StepReviewProps) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const docsDone = [...REQUIRED_DOCS, "national_id" as const].filter(
    (k) => !!state.docs[k],
  ).length;
  const docsTotal = REQUIRED_DOCS.length + 1;
  const areas = [
    state.home ? t("driver.setup.bases.home") : null,
    state.work ? t("driver.setup.bases.work") : null,
  ];

  const rows: { title: string; step: SetupStep; lines: string[] }[] = [
    {
      title: t("driver.setup.review.car"),
      step: 0,
      lines: [
        `${state.make.trim()} ${state.model.trim()}${state.year ? `, ${f.digits(state.year)}` : ""}`,
        f.join([
          state.color ? colorName(state.color, f.language) : null,
          t("car.seats", { count: state.seats, n: f.number(state.seats) }),
          state.airConditioning ? t("car.ac") : t("car.noAc"),
        ]),
        `${t("driver.setup.review.plate")}: ${f.plate(normalizePlate(state.province, state.plateNumber))}`,
      ],
    },
    { title: t("driver.setup.review.areas"), step: 1, lines: [f.join(areas)] },
    {
      title: t("driver.setup.review.docs"),
      step: 2,
      lines: [
        t("driver.setup.review.docsCount", {
          done: f.number(docsDone),
          total: f.number(docsTotal),
        }),
      ],
    },
  ];

  return (
    <View style={styles.wrap}>
      {error === "plate" && (
        <Banner tone="danger" message={t("driver.setup.review.plateTaken")} />
      )}
      {error === "failed" && (
        <Banner tone="danger" message={t("driver.setup.review.failed")} />
      )}
      {rows.map((row) => (
        <Card key={row.step} variant="outlined" padding="md">
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text variant="caption" color="textSecondary">
                {row.title}
              </Text>
              {row.lines.map((line, i) => (
                <Text
                  key={i}
                  variant={i === 0 ? "bodyStrong" : "callout"}
                  color={i === 0 ? "text" : "textSecondary"}
                >
                  {line}
                </Text>
              ))}
            </View>
            <Button
              title={t("driver.setup.review.edit")}
              variant="ghost"
              size="sm"
              onPress={() => goTo(row.step)}
            />
          </View>
        </Card>
      ))}
      <PriceNote variant="card" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  rowText: { flex: 1, gap: 2 },
});
