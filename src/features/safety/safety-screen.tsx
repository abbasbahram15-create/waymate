import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Share, StyleSheet, View } from "react-native";

import {
  Banner,
  Button,
  Card,
  Icon,
  IconTile,
  ListItem,
  SegmentedControl,
  Text,
  useToast,
} from "@/components/ui";
import {
  defaultEmergencyRegion,
  EMERGENCY_NUMBERS,
  EMERGENCY_NUMBERS_CHECKED_ON,
  type EmergencyNumber,
  type EmergencyRegion,
} from "@/config/emergency";
import { shareTripText } from "@/features/rides/rider/share-trip";
import { isolateLTR, useFormat } from "@/i18n/format";
import { normalizeDigits } from "@/utils/digits";
import { useAppLanguage } from "@/i18n/use-app-language";
import { useCurrentPosition } from "@/services/location";
import { useMyBookings } from "@/services/queries";
import { useTheme } from "@/theme";
import { radius, spacing } from "@/theme/tokens";
import { haptic } from "@/utils/haptics";
import { logger } from "@/utils/logger";
import { todayInBaghdad } from "@/utils/time";

import { SUPPORT_EMAIL } from "../profile/contact";
import { Group, SettingsPage } from "../settings/settings-parts";
import {
  loadTrustedContacts,
  MAX_TRUSTED_CONTACTS,
  type TrustedContact,
} from "./trusted-contacts";

const TIPS = ["t1", "t2", "t3", "t4", "t5"] as const;

export function SafetyScreen() {
  const { t } = useTranslation("safety");
  const f = useFormat();
  /** Emergency numbers are phone numbers: Latin digits in every language, always left-to-right. */
  const latin = (dial: string) => isolateLTR(normalizeDigits(dial));
  const theme = useTheme();
  const toast = useToast();
  const { language } = useAppLanguage();
  const fix = useCurrentPosition();
  // Baghdad is the fallback fix, not a real one: without a real fix the language decides.
  const initial = defaultEmergencyRegion(
    fix.source === "default" ? null : fix.coords,
    language,
  );
  const [region, setRegion] = useState<EmergencyRegion>(initial);
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const bookings = useMyBookings();

  useEffect(() => {
    void loadTrustedContacts().then(setContacts);
  }, []);

  const numbers = EMERGENCY_NUMBERS[region];
  const primary = numbers.find((n) => n.primary) ?? numbers[0];
  const others = numbers.filter((n) => n !== primary);

  const call = async (n: EmergencyNumber) => {
    haptic("heavy");
    try {
      await Linking.openURL(`tel:${n.dial}`);
    } catch (e) {
      logger.warn("Could not start the call", e);
      toast.show({
        message: t("sos.failed", { number: latin(n.dial) }),
        tone: "danger",
      });
    }
  };

  const today = todayInBaghdad();
  const next = (bookings.data ?? [])
    .filter((b) => b.booking.status === "confirmed" && b.trip.date >= today)
    .sort((a, b) =>
      `${a.trip.date} ${a.trip.departureTime}`.localeCompare(
        `${b.trip.date} ${b.trip.departureTime}`,
      ),
    )[0];

  const shareTrip = async () => {
    if (!next) return;
    try {
      await Share.share({ message: shareTripText(next, f) });
    } catch (e) {
      logger.warn("Share failed", e);
    }
  };

  const serviceName = (n: EmergencyNumber) => t(`sos.service.${n.service}`);

  return (
    <SettingsPage title={t("title")} testID="safety-screen">
      <Card variant="elevated" padding="lg" style={styles.sos}>
        <View style={styles.sosHead}>
          <IconTile icon={{ name: "alert-circle" }} tone="danger" size={44} />
          <View style={styles.flex}>
            <Text variant="headline">{t("sos.title")}</Text>
            <Text variant="caption" color="textSecondary">
              {t("sos.subtitle")}
            </Text>
          </View>
        </View>
        <SegmentedControl<EmergencyRegion>
          value={region}
          onChange={setRegion}
          testID="sos-region"
          options={[
            { value: "federal", label: t("sos.region.federal") },
            { value: "kurdistan", label: t("sos.region.kurdistan") },
          ]}
        />
        <Button
          title={t("sos.callNumber", { number: latin(primary.dial) })}
          variant="danger"
          size="lg"
          icon={{ name: "call" }}
          fullWidth
          onPress={() => void call(primary)}
          accessibilityHint={t("sos.call", {
            service: serviceName(primary),
            number: latin(primary.dial),
          })}
          testID="sos-primary"
        />
        <Text variant="callout" color="textSecondary" align="center">
          {serviceName(primary)}
        </Text>
        <View style={styles.numbers}>
          {others.map((n) => (
            <Button
              key={`${n.service}-${n.dial}`}
              title={`${serviceName(n)}  ${latin(n.dial)}`}
              variant="secondary"
              size="md"
              icon={{ name: "call" }}
              fullWidth
              onPress={() => void call(n)}
              accessibilityHint={t("sos.call", {
                service: serviceName(n),
                number: latin(n.dial),
              })}
              testID={`sos-${n.service}`}
            />
          ))}
        </View>
        <Text variant="caption" color="textSecondary">
          {t("sos.note", { date: f.monthYear(EMERGENCY_NUMBERS_CHECKED_ON) })}
        </Text>
      </Card>

      <Group title={t("contacts.title")} footnote={t("contacts.private")}>
        <ListItem
          title={
            contacts.length
              ? f.join(contacts.map((c) => c.name))
              : t("contacts.empty.title")
          }
          subtitle={t("contacts.summary")}
          leading={<IconTile icon={{ name: "people" }} />}
          trailing={
            <View
              style={[
                styles.count,
                { backgroundColor: theme.colors.primarySoft },
              ]}
            >
              <Text variant="caption" weight="700" color="primary" tabular>
                {t("contacts.count", {
                  count: f.number(contacts.length),
                  max: f.number(MAX_TRUSTED_CONTACTS),
                })}
              </Text>
            </View>
          }
          chevron
          onPress={() => router.push("/safety/contacts")}
          testID="safety-contacts"
        />
      </Group>

      <View style={styles.block}>
        <Text
          variant="callout"
          weight="700"
          color="textSecondary"
          accessibilityRole="header"
        >
          {t("trip.title")}
        </Text>
        {next ? (
          <Card variant="outlined" padding="md">
            <View style={styles.tripRow}>
              <Icon name="paper-plane" size={22} color="primary" />
              <Text variant="callout" color="textSecondary" style={styles.flex}>
                {t("trip.message")}
              </Text>
            </View>
            <Button
              title={t("trip.button")}
              variant="tertiary"
              icon={{ name: "share-outline" }}
              onPress={() => void shareTrip()}
              fullWidth
              testID="safety-share-trip"
            />
          </Card>
        ) : (
          <Banner
            tone="neutral"
            message={t("trip.none")}
            testID="safety-no-trip"
          />
        )}
      </View>

      <Group title={t("tips.title")}>
        {TIPS.map((tip) => (
          <ListItem
            key={tip}
            title={t(`tips.${tip}`)}
            leading={<Icon name="checkmark-circle" size={22} color="success" />}
          />
        ))}
      </Group>

      <Banner
        tone="primary"
        icon={{ name: "flag" }}
        title={t("report.title")}
        message={t("report.hint")}
        action={{
          label: t("report.action"),
          onPress: () =>
            void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
              toast.show({ message: SUPPORT_EMAIL, tone: "neutral" }),
            ),
        }}
        testID="safety-report"
      />
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  sos: { gap: spacing.md, borderRadius: radius.xl },
  sosHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
  numbers: { gap: spacing.xs },
  count: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  block: { gap: spacing.xs },
  tripRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
});
