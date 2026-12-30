import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Icon, Text, toneColors } from "@/components/ui";
import { useTheme } from "@/theme";

/** Green shield for drivers whose licence and taxi permit were checked. */
export function VerifiedBadge({ compact = false }: { compact?: boolean }) {
  const theme = useTheme();
  const { t } = useTranslation("rides");
  const tone = toneColors(theme, "success");
  return (
    <View
      accessible
      accessibilityLabel={t("verified.label")}
      style={[
        styles.pill,
        { backgroundColor: tone.soft, paddingHorizontal: compact ? 6 : 8 },
      ]}
    >
      <Icon
        name="shield-checkmark"
        size={compact ? 12 : 14}
        color={tone.onSoft}
      />
      <Text variant="caption" weight="600" style={{ color: tone.onSoft }}>
        {t("verified.badge")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 3,
    borderRadius: 999,
    alignSelf: "flex-start",
  },
});
