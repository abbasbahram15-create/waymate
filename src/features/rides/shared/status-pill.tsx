import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text, toneColors, type Tone } from "@/components/ui";
import { useTheme } from "@/theme";

export interface StatusPillProps {
  label: string;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
}

/** A readable status label (13px, soft background). The shared Badge is for counts; Arabic and Kurdish words need more room. */
export function StatusPill({
  label,
  tone = "primary",
  style,
}: StatusPillProps) {
  const theme = useTheme();
  const colors = toneColors(theme, tone);
  return (
    <View style={[styles.pill, { backgroundColor: colors.soft }, style]}>
      <Text
        variant="caption"
        weight="700"
        style={{ color: colors.onSoft }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: 26,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
});
