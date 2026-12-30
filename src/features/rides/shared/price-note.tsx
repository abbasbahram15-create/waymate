import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Card, Icon, Text } from "@/components/ui";
import { useTheme } from "@/theme";

/** Listings never show a price: "Price: agree in chat". The `card` variant explains it at booking time. */
export function PriceNote({
  variant = "inline",
}: {
  variant?: "inline" | "card";
}) {
  const theme = useTheme();
  const { t } = useTranslation("rides");
  if (variant === "card") {
    return (
      <Card variant="filled" padding="md">
        <View style={styles.card}>
          <Icon name="chatbubbles" size={22} color="primary" />
          <View style={styles.cardText}>
            <Text variant="bodyStrong">{t("price.title")}</Text>
            <Text variant="callout" color="textSecondary">
              {t("price.long")}
            </Text>
          </View>
        </View>
      </Card>
    );
  }
  return (
    <View style={styles.inline}>
      <Icon
        name="chatbubble-ellipses-outline"
        size={15}
        color={theme.colors.textSecondary}
      />
      <Text variant="caption" color="textSecondary">
        {t("price.short")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  card: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  cardText: { flex: 1, gap: 2 },
});
