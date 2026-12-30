import { Image } from "expo-image";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Banner,
  Button,
  Card,
  Icon,
  IconTile,
  Text,
  useToast,
} from "@/components/ui";
import type { VerificationDocKind } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

import { CAN_USE_CAMERA, pickDocument, type PickSource } from "./pick-document";
import { OPTIONAL_DOCS, REQUIRED_DOCS, docErrors } from "./setup-state";
import type { StepProps } from "./step-car";

const DOC_ICONS: Record<
  VerificationDocKind,
  | "card-outline"
  | "car-sport-outline"
  | "document-text-outline"
  | "person-outline"
> = {
  driving_license: "card-outline",
  taxi_permit: "car-sport-outline",
  vehicle_registration: "document-text-outline",
  national_id: "person-outline",
};

export function StepDocuments({ state, update, showErrors }: StepProps) {
  const { t } = useTranslation("rides");
  const theme = useTheme();
  const toast = useToast();
  const [denied, setDenied] = useState(false);

  const pick = async (kind: VerificationDocKind, source: PickSource) => {
    const result = await pickDocument(source);
    if (result.status === "ok") {
      setDenied(false);
      update({ docs: { ...state.docs, [kind]: result.uri } });
    } else if (result.status === "denied") setDenied(true);
    else if (result.status === "error")
      toast.show({ message: t("driver.setup.docs.pickError"), tone: "danger" });
  };
  const remove = (kind: VerificationDocKind) => {
    const { [kind]: _removed, ...rest } = state.docs;
    update({ docs: rest });
  };

  const renderDoc = (kind: VerificationDocKind, required: boolean) => {
    const uri = state.docs[kind];
    const name = t(`driver.setup.docs.kinds.${kind}`);
    return (
      <Card key={kind} variant="outlined" padding="md" testID={`doc-${kind}`}>
        <View
          style={styles.head}
          accessible
          accessibilityLabel={
            uri
              ? t("driver.setup.docs.a11yAdded", { kind: name })
              : t("driver.setup.docs.a11yMissing", { kind: name })
          }
        >
          {uri ? (
            <Image
              source={{ uri }}
              style={[styles.thumb, { borderRadius: theme.radius.md }]}
              contentFit="cover"
              accessibilityIgnoresInvertColors
            />
          ) : (
            <IconTile
              icon={{ name: DOC_ICONS[kind] }}
              tone="primary"
              size={56}
            />
          )}
          <View style={styles.headText}>
            <Text variant="bodyStrong">{name}</Text>
            <View style={styles.status}>
              {uri && (
                <Icon
                  name="checkmark-circle"
                  size={16}
                  color={theme.colors.success}
                />
              )}
              <Text
                variant="caption"
                color={uri ? "success" : "textSecondary"}
                weight="600"
              >
                {uri
                  ? t("driver.setup.docs.added")
                  : required
                    ? t("driver.setup.docs.required")
                    : t("driver.setup.docs.optional")}
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.actions}>
          {CAN_USE_CAMERA && (
            <Button
              title={t("driver.setup.docs.take")}
              icon={{ name: "camera-outline" }}
              variant={uri ? "tertiary" : "secondary"}
              size="sm"
              onPress={() => void pick(kind, "camera")}
              testID={`doc-${kind}-camera`}
            />
          )}
          <Button
            title={
              uri
                ? t("driver.setup.docs.replace")
                : t("driver.setup.docs.choose")
            }
            icon={{ name: "image-outline" }}
            variant={uri ? "tertiary" : "secondary"}
            size="sm"
            onPress={() => void pick(kind, "library")}
            testID={`doc-${kind}-library`}
          />
          {uri && (
            <Button
              title={t("driver.setup.docs.remove")}
              variant="ghost"
              size="sm"
              onPress={() => remove(kind)}
            />
          )}
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.wrap}>
      <Text variant="body" color="textSecondary">
        {t("driver.setup.docs.intro")}
      </Text>
      {REQUIRED_DOCS.map((kind) => renderDoc(kind, true))}
      {OPTIONAL_DOCS.map((kind) => renderDoc(kind, false))}
      {denied && (
        <Banner tone="warning" message={t("driver.setup.docs.cameraDenied")} />
      )}
      {showErrors && docErrors(state).length > 0 && (
        <Banner tone="danger" message={t("driver.setup.docs.errors.docs")} />
      )}
      <View style={styles.privacy}>
        <Icon
          name="lock-closed-outline"
          size={18}
          color={theme.colors.textSecondary}
        />
        <Text variant="caption" color="textSecondary" style={styles.headText}>
          {t("driver.setup.docs.privacy")}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  thumb: { width: 56, height: 56 },
  headText: { flex: 1, gap: 2 },
  status: { flexDirection: "row", alignItems: "center", gap: 4 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  privacy: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
});
