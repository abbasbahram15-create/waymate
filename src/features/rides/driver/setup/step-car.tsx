import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";

import {
  Chip,
  Icon,
  ListItem,
  PressableScale,
  Sheet,
  Stepper,
  SwitchRow,
  Text,
  TextField,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useTheme } from "@/theme";
import { carColors, spacing, type CarColorName } from "@/theme/tokens";
import { normalizeDigits } from "@/utils/digits";

import { colorName } from "../../shared/vehicle";
import { PLATE_PROVINCES, TAXI_MODELS } from "./car-data";
import { carErrors, type SetupError, type SetupState } from "./setup-state";

export interface StepProps {
  state: SetupState;
  update: (patch: Partial<SetupState>) => void;
  showErrors: boolean;
}

const COLOR_NAMES = Object.keys(carColors) as CarColorName[];

export function StepCar({ state, update, showErrors }: StepProps) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const theme = useTheme();
  const [provinceOpen, setProvinceOpen] = useState(false);
  const errors: SetupError[] = showErrors ? carErrors(state) : [];
  const has = (e: SetupError) => errors.includes(e);
  const provinceKey = PLATE_PROVINCES.find(
    (p) => p.plateName === state.province,
  )?.key;

  return (
    <View style={styles.wrap}>
      <Text variant="body" color="textSecondary">
        {t("driver.setup.car.intro")}
      </Text>

      <View style={styles.block}>
        <Text variant="caption" color="textSecondary">
          {t("driver.setup.car.suggestions")}
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {TAXI_MODELS.map((m) => (
            <Chip
              key={`${m.make}-${m.model}`}
              label={`${m.make} ${m.model}`}
              selected={state.make === m.make && state.model === m.model}
              onPress={() => update({ make: m.make, model: m.model })}
            />
          ))}
        </ScrollView>
      </View>

      <View style={styles.pair}>
        <TextField
          style={styles.half}
          label={t("driver.setup.car.make")}
          value={state.make}
          onChangeText={(make) => update({ make })}
          maxLength={24}
          error={has("make") ? t("driver.setup.car.errors.make") : null}
          direction="ltr"
          autoCapitalize="words"
          testID="setup-make"
        />
        <TextField
          style={styles.half}
          label={t("driver.setup.car.model")}
          value={state.model}
          onChangeText={(model) => update({ model })}
          maxLength={24}
          error={has("model") ? t("driver.setup.car.errors.model") : null}
          direction="ltr"
          autoCapitalize="words"
          testID="setup-model"
        />
      </View>

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.setup.car.color")}</Text>
        <View style={styles.swatches} accessibilityRole="radiogroup">
          {COLOR_NAMES.map((name) => {
            const selected = state.color === name;
            const label = colorName(name, f.language);
            return (
              <PressableScale
                key={name}
                onPress={() => update({ color: name })}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                testID={`setup-color-${name}`}
                style={[
                  styles.swatch,
                  {
                    backgroundColor: carColors[name],
                    borderColor: selected
                      ? theme.colors.primary
                      : theme.colors.border,
                    borderWidth: selected ? 3 : 1,
                  },
                ]}
              >
                {selected && (
                  <Icon
                    name="checkmark"
                    size={20}
                    color={
                      name === "white" ||
                      name === "yellow" ||
                      name === "silver" ||
                      name === "beige"
                        ? theme.colors.primary
                        : theme.colors.onPrimary
                    }
                  />
                )}
              </PressableScale>
            );
          })}
        </View>
        {state.color && (
          <Text variant="caption" color="textSecondary">
            {colorName(state.color, f.language)}
          </Text>
        )}
        {has("color") && (
          <Text variant="caption" style={{ color: theme.colors.danger }}>
            {t("driver.setup.car.errors.color")}
          </Text>
        )}
      </View>

      <TextField
        label={t("driver.setup.car.year")}
        value={state.year}
        onChangeText={(year) =>
          update({
            year: normalizeDigits(year)
              .replace(/[^0-9]/g, "")
              .slice(0, 4),
          })
        }
        keyboardType="number-pad"
        maxLength={4}
        error={has("year") ? t("driver.setup.car.errors.year") : null}
        direction="ltr"
        testID="setup-year"
      />

      <View style={styles.block}>
        <Text variant="bodyStrong">{t("driver.setup.car.plateNumber")}</Text>
        <PressableScale
          onPress={() => setProvinceOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${t("driver.setup.car.province")}: ${provinceKey ? t(`driver.setup.car.provinces.${provinceKey}` as "driver.setup.car.provinces.baghdad") : t("driver.setup.car.provincePlaceholder")}`}
          testID="setup-province"
          style={[
            styles.select,
            {
              borderColor: has("province")
                ? theme.colors.danger
                : "transparent",
              backgroundColor: theme.colors.surfaceAlt,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <Text
            variant="body"
            color={provinceKey ? "text" : "textTertiary"}
            style={styles.selectText}
          >
            {provinceKey
              ? t(
                  `driver.setup.car.provinces.${provinceKey}` as "driver.setup.car.provinces.baghdad",
                )
              : t("driver.setup.car.provincePlaceholder")}
          </Text>
          <Icon
            name="chevron-down"
            size={18}
            color={theme.colors.textTertiary}
          />
        </PressableScale>
        {has("province") && (
          <Text variant="caption" style={{ color: theme.colors.danger }}>
            {t("driver.setup.car.errors.province")}
          </Text>
        )}
        <TextField
          value={state.plateNumber}
          onChangeText={(plateNumber) =>
            update({
              plateNumber: normalizeDigits(plateNumber)
                .replace(/[^0-9]/g, "")
                .slice(0, 7),
            })
          }
          placeholder="12345"
          keyboardType="number-pad"
          maxLength={7}
          hint={t("driver.setup.car.plateHint")}
          error={has("plate") ? t("driver.setup.car.errors.plate") : null}
          direction="ltr"
          accessibilityLabel={t("driver.setup.car.plateNumber")}
          testID="setup-plate"
        />
      </View>

      <View style={styles.block}>
        <Stepper
          value={state.seats}
          min={1}
          max={6}
          onChange={(seats) => update({ seats })}
          label={t("driver.setup.car.seats")}
          testID="setup-seats"
        />
        <Text variant="caption" color="textSecondary">
          {t("driver.setup.car.seatsHelp")}
        </Text>
      </View>

      <SwitchRow
        title={t("driver.setup.car.ac")}
        subtitle={t("driver.setup.car.acHelp")}
        icon={{ name: "snow-outline" }}
        value={state.airConditioning}
        onValueChange={(airConditioning) => update({ airConditioning })}
        testID="setup-ac"
      />

      <Sheet
        visible={provinceOpen}
        onClose={() => setProvinceOpen(false)}
        title={t("driver.setup.car.province")}
        snap="half"
      >
        {PLATE_PROVINCES.map((p) => (
          <ListItem
            key={p.key}
            title={t(
              `driver.setup.car.provinces.${p.key}` as "driver.setup.car.provinces.baghdad",
            )}
            trailing={
              state.province === p.plateName ? (
                <Icon name="checkmark" size={20} color={theme.colors.primary} />
              ) : undefined
            }
            onPress={() => {
              update({ province: p.plateName });
              setProvinceOpen(false);
            }}
            testID={`province-${p.key}`}
          />
        ))}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.lg },
  block: { gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  pair: { flexDirection: "row", gap: spacing.sm },
  half: { flex: 1 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  swatch: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  select: {
    minHeight: 52,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  selectText: { flex: 1 },
});
