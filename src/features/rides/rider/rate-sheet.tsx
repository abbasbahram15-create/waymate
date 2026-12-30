import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Button,
  errorCodeOf,
  RatingInput,
  Sheet,
  TextField,
  useToast,
} from "@/components/ui";
import { useRateBooking } from "@/services/queries";
import { spacing } from "@/theme/tokens";

export interface RateSheetProps {
  visible: boolean;
  onClose: () => void;
  bookingId: string;
  driverName: string;
}

/** Stars plus an optional comment after a completed ride. */
export function RateSheet({
  visible,
  onClose,
  bookingId,
  driverName,
}: RateSheetProps) {
  const { t } = useTranslation("rides");
  const { t: tErrors } = useTranslation("errors");
  const toast = useToast();
  const rate = useRateBooking();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");

  const submit = () => {
    if (stars < 1 || rate.isPending) return;
    rate.mutate(
      { bookingId, stars, comment: comment.trim() || undefined },
      {
        onSuccess: () => {
          toast.show({ message: t("status.rate.thanks"), tone: "success" });
          onClose();
        },
        onError: (error) =>
          toast.show({ message: tErrors(errorCodeOf(error)), tone: "danger" }),
      },
    );
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t("status.rate.title", { name: driverName })}
      footer={
        <Button
          title={t("status.rate.submit")}
          disabled={stars < 1}
          loading={rate.isPending}
          onPress={submit}
          testID="rate-submit"
        />
      }
    >
      <View style={styles.body}>
        <RatingInput
          value={stars}
          onChange={setStars}
          accessibilityLabel={t("status.rate.starsLabel")}
          size={44}
          style={styles.stars}
        />
        <TextField
          label={t("status.rate.comment")}
          value={comment}
          onChangeText={setComment}
          maxLength={140}
          counter
          multiline
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  stars: { alignSelf: "center" },
});
