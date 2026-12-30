import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { useFormat } from "@/i18n/format";
import { useTheme } from "@/theme";

import { Text } from "./text";
import { toneColors, type Tone } from "./tones";

export interface BadgeProps {
  /** A count (shown as "99+" above 99) or a short word. */
  label?: string | number;
  tone?: Tone;
  /** A small dot without text. */
  dot?: boolean;
  /** Quiet style (soft background) instead of solid. */
  soft?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Badge({
  label,
  tone = "danger",
  dot = false,
  soft = false,
  style,
}: BadgeProps) {
  const theme = useTheme();
  const f = useFormat();
  const colors = toneColors(theme, tone);
  const bg = soft ? colors.soft : colors.solid;
  const fg = soft ? colors.onSoft : colors.onSolid;

  if (dot || label == null) {
    return (
      <View
        style={[
          styles.dot,
          { backgroundColor: bg, borderColor: theme.colors.surface },
          style,
        ]}
      />
    );
  }
  const text =
    typeof label === "number"
      ? label > 99
        ? `${f.number(99)}+`
        : f.number(label)
      : label;
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: bg, borderColor: theme.colors.surface },
        style,
      ]}
    >
      <Text
        variant="micro"
        weight="700"
        style={{ color: fg }}
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
      >
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  pill: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
