import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Avatar,
  Button,
  Card,
  EmptyState,
  SwitchRow,
  Text,
  TextField,
  useToast,
} from "@/components/ui";
import { profileName } from "@/features/chat/names";
import { useAppLanguage } from "@/i18n/use-app-language";
import { isServiceError } from "@/services/contracts";
import {
  useBlockUser,
  usePublicProfile,
  useReportUser,
} from "@/services/queries";
import type { ReportUserReason } from "@/services/types";
import { spacing } from "@/theme/tokens";
import { haptic } from "@/utils/haptics";
import { idParam } from "@/utils/id-param";

import { noWebOutline } from "../onboarding/web-style";
import { Group, RadioRow, SettingsPage } from "../settings/settings-parts";

const REASONS: readonly ReportUserReason[] = [
  "harassment",
  "unsafe_driving",
  "no_show",
  "scam",
  "inappropriate",
  "fake_profile",
  "other",
];
const DETAILS_MAX = 140;

export function ReportUserScreen() {
  const { t } = useTranslation("safety");
  const { t: te } = useTranslation("errors");
  const { t: tc } = useTranslation("common");
  const params = useLocalSearchParams<{ userId?: string }>();
  const userId = idParam(params.userId);
  const toast = useToast();
  const person = usePublicProfile(userId);
  const { language } = useAppLanguage();
  const report = useReportUser();
  const block = useBlockUser();
  const [reason, setReason] = useState<ReportUserReason | null>(null);
  const [details, setDetails] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);

  if (!userId) {
    return (
      <SettingsPage title={t("reportUser.title")} testID="report-user-screen">
        <EmptyState
          illustration="error"
          title={t("reportUser.missing")}
          action={{ label: tc("actions.back"), onPress: () => router.back() }}
        />
      </SettingsPage>
    );
  }

  const send = async () => {
    if (!reason || report.isPending) return;
    try {
      await report.mutateAsync({
        userId,
        reason,
        ...(details.trim() ? { details: details.trim() } : {}),
      });
      if (alsoBlock) await block.mutateAsync(userId);
      haptic("success");
      toast.show({ message: t("reportUser.sent"), tone: "success" });
      router.back();
    } catch (e) {
      haptic("error");
      toast.show({
        message: te(isServiceError(e) ? e.code : "unknown"),
        tone: "danger",
      });
    }
  };

  return (
    <SettingsPage
      title={t("reportUser.title")}
      testID="report-user-screen"
      footer={
        <Button
          title={t("reportUser.send")}
          onPress={() => void send()}
          size="lg"
          fullWidth
          disabled={!reason}
          loading={report.isPending || block.isPending}
          testID="report-send"
        />
      }
    >
      {person.data ? (
        <Card
          variant="elevated"
          padding="md"
          style={styles.who}
          testID="report-person"
        >
          <Avatar
            name={profileName(person.data, language)}
            color={person.data.avatarColor}
            uri={person.data.avatarUrl}
            size={44}
          />
          <View style={styles.whoText}>
            <Text variant="caption" color="textSecondary">
              {t("reportUser.reporting")}
            </Text>
            <Text variant="bodyStrong" numberOfLines={2}>
              {profileName(person.data, language)}
            </Text>
          </View>
        </Card>
      ) : null}
      <Group title={t("reportUser.subtitle")}>
        {REASONS.map((value) => (
          <RadioRow
            key={value}
            title={t(`reportUser.reason.${value}`)}
            selected={reason === value}
            onPress={() => setReason(value)}
            testID={`report-reason-${value}`}
          />
        ))}
      </Group>
      <View style={styles.fields}>
        <TextField
          label={t("reportUser.details.label")}
          value={details}
          onChangeText={setDetails}
          placeholder={t("reportUser.details.placeholder")}
          multiline
          maxLength={DETAILS_MAX}
          counter
          inputStyle={noWebOutline}
          testID="report-details"
        />
        <Group>
          <SwitchRow
            title={t("reportUser.block.title")}
            subtitle={t("reportUser.block.hint")}
            icon={{ name: "ban" }}
            value={alsoBlock}
            onValueChange={setAlsoBlock}
            testID="report-block"
          />
        </Group>
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg, paddingBottom: spacing.xxxl },
  who: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  whoText: { flex: 1 },
});
