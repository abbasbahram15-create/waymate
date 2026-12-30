import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";

import { Button, Chip, Sheet, Stepper, SwitchRow, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import type { TimeOfDay } from "@/services/types";
import { spacing } from "@/theme/tokens";
import { upcomingDates } from "@/utils/time";

import { defaultFilters, type RideFilters } from "./filters";

const TIMES: TimeOfDay[] = ["any", "morning", "afternoon", "evening"];

export interface FiltersSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: RideFilters;
  /** Applied as soon as a control changes: the list behind the sheet follows. */
  onChange: (filters: RideFilters) => void;
}

export function FiltersSheet({
  visible,
  onClose,
  filters,
  onChange,
}: FiltersSheetProps) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const days = upcomingDates(8);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t("filters.title")}
      footer={
        <View style={styles.footer}>
          <Button
            title={t("filters.reset")}
            variant="tertiary"
            onPress={() =>
              onChange({ ...defaultFilters(), near: filters.near })
            }
          />
          <Button
            title={t("filters.apply")}
            onPress={onClose}
            style={styles.apply}
          />
        </View>
      }
    >
      <View style={styles.body}>
        <View style={styles.group}>
          <Text variant="bodyStrong">{t("filters.day")}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {days.map((day) => (
              <Chip
                key={day}
                label={f.dayLabel(day)}
                selected={filters.day === day}
                onPress={() => onChange({ ...filters, day })}
              />
            ))}
          </ScrollView>
        </View>
        <View style={styles.group}>
          <Text variant="bodyStrong">{t("filters.time")}</Text>
          <View style={styles.wrap}>
            {TIMES.map((time) => (
              <Chip
                key={time}
                label={t(`filters.timeOfDay.${time}`)}
                selected={filters.timeOfDay === time}
                onPress={() => onChange({ ...filters, timeOfDay: time })}
              />
            ))}
          </View>
        </View>
        <View style={styles.group}>
          <Stepper
            label={t("filters.seats")}
            value={filters.minSeats}
            min={1}
            max={6}
            onChange={(minSeats) => onChange({ ...filters, minSeats })}
          />
        </View>
        <SwitchRow
          title={t("filters.verified")}
          subtitle={t("filters.verifiedHint")}
          icon={{ name: "shield-checkmark-outline" }}
          value={filters.verifiedOnly}
          onValueChange={(verifiedOnly) =>
            onChange({ ...filters, verifiedOnly })
          }
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.sm },
  group: { gap: spacing.xs },
  chips: { gap: spacing.xs, paddingEnd: spacing.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  footer: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  apply: { flex: 1 },
});
