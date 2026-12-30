import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  Button,
  errorCodeOf,
  RatingInput,
  Sheet,
  Text,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useRateBooking } from "@/services/queries";
import type { BookingWithContext } from "@/services/types";
import { spacing } from "@/theme/tokens";

import { personName } from "../shared/person";

export interface RateRidersSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Riders of the finished trip that the driver has not rated yet. */
  riders: readonly BookingWithContext[];
}

/** One row of stars per rider; every row with stars is saved. */
export function RateRidersSheet({
  visible,
  onClose,
  riders,
}: RateRidersSheetProps) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const f = useFormat();
  const toast = useToast();
  const rate = useRateBooking();
  const [stars, setStars] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  const chosen = riders.filter((r) => (stars[r.booking.id] ?? 0) > 0);

  const save = async () => {
    if (saving || chosen.length === 0) return;
    setSaving(true);
    try {
      for (const r of chosen)
        await rate.mutateAsync({
          bookingId: r.booking.id,
          stars: stars[r.booking.id],
        });
      toast.show({ message: t("driver.trip.rate.thanks"), tone: "success" });
      onClose();
    } catch (error) {
      toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t("driver.trip.rate.title")}
      footer={
        <Button
          title={t("driver.trip.rate.submit")}
          disabled={chosen.length === 0}
          loading={saving}
          fullWidth
          onPress={() => void save()}
          testID="rate-riders-submit"
        />
      }
    >
      <View style={styles.list}>
        {riders.length === 0 && (
          <Text variant="body" color="textSecondary" align="center">
            {t("driver.trip.rate.none")}
          </Text>
        )}
        {riders.map((r) => {
          const name = personName(r.rider, f.language);
          return (
            <View key={r.booking.id} style={styles.row}>
              <Avatar
                name={name}
                color={r.rider.avatarColor}
                uri={r.rider.avatarUrl}
                size={44}
              />
              <View style={styles.rowBody}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {name}
                </Text>
                <RatingInput
                  value={stars[r.booking.id] ?? 0}
                  onChange={(value) =>
                    setStars((s) => ({ ...s, [r.booking.id]: value }))
                  }
                  accessibilityLabel={t("driver.trip.rate.starsLabel", {
                    name,
                  })}
                  size={34}
                />
              </View>
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, paddingBottom: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  rowBody: { flex: 1, gap: spacing.xxs },
});
