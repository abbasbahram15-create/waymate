/**
 * /dev/kit — the UI kit gallery (demo builds only). Shows every component in every state, with a language
 * and appearance switcher so LTR/RTL and light/dark can be checked side by side.
 *
 * A screen like any other: the root layout supplies the providers (theme, toasts, dialogs, safe areas,
 * gestures) and the fonts, and on web applies `?lang=` and `?theme=` before the first screen shows.
 */
import { Redirect } from "expo-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  ILLUSTRATION_NAMES,
  Illustration,
} from "@/components/illustrations/illustration";
import {
  Avatar,
  AvatarStack,
  Badge,
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  FloatingPanel,
  Icon,
  IconButton,
  IconTile,
  ListItem,
  ProgressBar,
  Rating,
  RatingInput,
  Screen,
  ScreenHeader,
  SectionHeader,
  SegmentedControl,
  Sheet,
  Skeleton,
  SkeletonList,
  Stepper,
  SwitchRow,
  Text,
  TextField,
  useActionSheet,
  useConfirm,
  usePrompt,
  useToast,
} from "@/components/ui";
import {
  COUNTRY_DIAL_CODE,
  IS_DEMO,
  LANGUAGE_NATIVE_NAMES,
} from "@/config/app";
import { isolateLTR, useFormat } from "@/i18n/format";
import { setAppLanguage } from "@/i18n/use-app-language";
import { ServiceError } from "@/services/contracts";
import type { LanguageCode } from "@/services/types";
import { useSettingsStore } from "@/stores/settings-store";
import { useTheme } from "@/theme";
import {
  avatarColors,
  radius,
  spacing,
  type ColorTokens,
} from "@/theme/tokens";

/** Fixed "now" for the formats section, so the page renders the same every time. */
const DEMO_NOW = new Date("2026-12-05T09:00:00Z");
const FIVE_MINUTES_AGO = new Date(
  DEMO_NOW.getTime() - 5 * 60_000,
).toISOString();
const LANGUAGES: LanguageCode[] = ["en", "ar", "ckb"];
const NETWORK_ERROR = new ServiceError("network");
const UNKNOWN_ERROR = new ServiceError("unknown");

export default function KitRoute() {
  if (!IS_DEMO) return <Redirect href="/" />;
  return <KitScreen />;
}

function KitScreen() {
  const { t } = useTranslation("common");
  return (
    <Screen
      scroll
      header={
        <ScreenHeader
          title={t("kit.title")}
          subtitle={t("kit.subtitle")}
          large
        />
      }
      contentContainerStyle={styles.content}
    >
      <SettingsPanel />
      <TypeSection />
      <ColorSection />
      <ButtonSection />
      <IconButtonSection />
      <ChipSection />
      <SegmentedSection />
      <PeopleSection />
      <ListSection />
      <FieldSection />
      <ControlSection />
      <CardSection />
      <BannerSection />
      <ProgressSection />
      <StateSection />
      <OverlaySection />
      <PanelSection />
      <HeaderSection />
      <IllustrationSection />
      <FormatSection />
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <SectionHeader title={title} />
      {children}
    </View>
  );
}

function Row({
  children,
  wrap = true,
}: {
  children: ReactNode;
  wrap?: boolean;
}) {
  return <View style={[styles.row, wrap && styles.wrap]}>{children}</View>;
}

function SettingsPanel() {
  const { t } = useTranslation("common");
  const theme = useTheme();
  const language = useSettingsStore((s) => s.language) ?? "en";
  const setTheme = useSettingsStore((s) => s.setTheme);
  return (
    <Card variant="filled" style={styles.stack}>
      <Text variant="callout" weight="600" color="textSecondary">
        {t("kit.language")}
      </Text>
      <SegmentedControl
        testID="kit-language"
        options={LANGUAGES.map((value) => ({
          value,
          label: LANGUAGE_NATIVE_NAMES[value],
        }))}
        value={language}
        onChange={(value) => void setAppLanguage(value)}
      />
      <Text
        variant="callout"
        weight="600"
        color="textSecondary"
        style={styles.gapTop}
      >
        {t("kit.appearance")}
      </Text>
      <SegmentedControl
        testID="kit-theme"
        options={[
          {
            value: "light",
            label: t("kit.light"),
            icon: { name: "sunny-outline" },
          },
          {
            value: "dark",
            label: t("kit.dark"),
            icon: { name: "moon-outline" },
          },
        ]}
        value={theme.scheme}
        onChange={setTheme}
      />
    </Card>
  );
}

function TypeSection() {
  const { t } = useTranslation("common");
  const f = useFormat();
  return (
    <Section title={t("kit.sections.type")}>
      <View style={styles.stackTight}>
        <Text variant="display">{t("kit.type.display")}</Text>
        <Text variant="title">{t("kit.type.title")}</Text>
        <Text variant="headline">{t("kit.type.headline")}</Text>
        <Text variant="body">{t("kit.type.body")}</Text>
        <Text variant="bodyStrong">{t("kit.type.callout")}</Text>
        <Text variant="callout" color="textSecondary">
          {t("kit.type.callout")}
        </Text>
        <Text variant="caption" color="textSecondary">
          {t("kit.type.caption")}
        </Text>
        <Text variant="micro" color="textTertiary">
          {t("kit.type.micro")}
        </Text>
        <Text variant="navNumber" tabular>
          {f.distance(350)}
        </Text>
      </View>
    </Section>
  );
}

const SWATCHES: {
  key: keyof ColorTokens;
  label:
    | "bg"
    | "surface"
    | "surfaceAlt"
    | "primary"
    | "accent"
    | "success"
    | "warning"
    | "danger";
}[] = [
  { key: "bg", label: "bg" },
  { key: "surface", label: "surface" },
  { key: "surfaceAlt", label: "surfaceAlt" },
  { key: "primary", label: "primary" },
  { key: "accent", label: "accent" },
  { key: "success", label: "success" },
  { key: "warning", label: "warning" },
  { key: "danger", label: "danger" },
];

function ColorSection() {
  const { t } = useTranslation("common");
  const theme = useTheme();
  return (
    <Section title={t("kit.sections.colors")}>
      <View style={styles.swatches}>
        {SWATCHES.map(({ key, label }) => (
          <View key={key} style={styles.swatch}>
            <View
              style={[
                styles.swatchChip,
                {
                  backgroundColor: theme.colors[key],
                  borderColor: theme.colors.border,
                },
              ]}
            />
            <Text
              variant="caption"
              color="textSecondary"
              align="center"
              numberOfLines={1}
            >
              {t(`kit.colors.${label}`)}
            </Text>
          </View>
        ))}
      </View>
    </Section>
  );
}

function ButtonSection() {
  const { t } = useTranslation("common");
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const send = () => {
    setSending(true);
    setTimeout(() => setSending(false), 1500);
  };
  return (
    <Section title={t("kit.sections.buttons")}>
      <View style={styles.stack}>
        <Button
          title={t("kit.buttons.primary")}
          onPress={send}
          loading={sending}
          fullWidth
          testID="kit-button-primary"
        />
        <Button
          title={t("kit.buttons.secondary")}
          variant="secondary"
          icon={{ name: "chatbubble-ellipses-outline" }}
          onPress={() => {}}
          fullWidth
        />
        <Button
          title={t("kit.buttons.tertiary")}
          variant="tertiary"
          onPress={() => {}}
          fullWidth
        />
        <Button
          title={t("kit.buttons.accent")}
          variant="accent"
          icon={{ name: "alert-circle", set: "mci" }}
          onPress={() => {}}
          fullWidth
        />
        <Button
          title={t("kit.buttons.danger")}
          variant="danger"
          onPress={() =>
            toast.show({ message: t("kit.buttons.danger"), tone: "danger" })
          }
          fullWidth
        />
        <Button
          title={t("kit.buttons.ghost")}
          variant="ghost"
          onPress={() => {}}
          fullWidth
        />
        <Row>
          <Button
            title={t("kit.buttons.loading")}
            size="md"
            loading
            onPress={() => {}}
          />
          <Button
            title={t("kit.buttons.disabled")}
            size="md"
            disabled
            onPress={() => {}}
          />
        </Row>
        <Row>
          <Button
            title={t("kit.buttons.small")}
            size="sm"
            variant="secondary"
            icon={{ name: "create-outline" }}
            onPress={() => {}}
          />
          <Button
            title={t("kit.buttons.withIcon")}
            size="sm"
            variant="tertiary"
            icon={{ name: "arrow-forward" }}
            iconPosition="end"
            iconFlipInRTL
            onPress={() => {}}
          />
        </Row>
      </View>
    </Section>
  );
}

function IconButtonSection() {
  const { t } = useTranslation("common");
  const f = useFormat();
  const [selected, setSelected] = useState(true);
  return (
    <Section title={t("kit.sections.iconButtons")}>
      <Row>
        <IconButton
          icon={{ name: "navigate" }}
          variant="filled"
          accessibilityLabel={t("actions.next")}
          onPress={() => {}}
        />
        <IconButton
          icon={{ name: "share-outline" }}
          accessibilityLabel={t("actions.share")}
          onPress={() => {}}
        />
        <IconButton
          icon={{ name: "ellipsis-horizontal" }}
          variant="plain"
          accessibilityLabel={t("actions.moreOptions")}
          onPress={() => {}}
        />
        <IconButton
          icon={{ name: "locate" }}
          variant="floating"
          accessibilityLabel={t("actions.change")}
          onPress={() => {}}
        />
        <IconButton
          icon={{ name: "chatbubbles-outline" }}
          badge={3}
          accessibilityLabel={t("a11y.unread", { value: f.number(3) })}
          onPress={() => {}}
        />
      </Row>
      <Row>
        <IconButton
          icon={{ name: "layers-outline" }}
          size="lg"
          variant="floating"
          accessibilityLabel={t("actions.change")}
          onPress={() => {}}
        />
        <IconButton
          icon={{ name: "car", set: "mci" }}
          size="lg"
          selected={selected}
          accessibilityLabel={t("kit.segments.driver")}
          onPress={() => setSelected((v) => !v)}
        />
        <IconButton
          icon={{ name: "chevron-forward" }}
          size="lg"
          flipInRTL
          accessibilityLabel={t("actions.next")}
          onPress={() => {}}
        />
        <IconButton
          icon={{ name: "trash-outline" }}
          size="lg"
          disabled
          accessibilityLabel={t("actions.delete")}
          onPress={() => {}}
        />
      </Row>
    </Section>
  );
}

const FILTERS = ["morning", "evening", "verifiedOnly", "nearHome"] as const;
type Filter = (typeof FILTERS)[number];

function ChipSection() {
  const { t } = useTranslation("common");
  const [filters, setFilters] = useState<Filter[]>(["morning", "verifiedOnly"]);
  const toggle = (filter: Filter) =>
    setFilters((list) =>
      list.includes(filter)
        ? list.filter((x) => x !== filter)
        : [...list, filter],
    );
  return (
    <Section title={t("kit.sections.chips")}>
      <Row>
        {FILTERS.map((filter) => (
          <Chip
            key={filter}
            label={t(`kit.chips.${filter}`)}
            selected={filters.includes(filter)}
            onPress={() => toggle(filter)}
            icon={
              filter === "verifiedOnly"
                ? { name: "shield-checkmark-outline" }
                : undefined
            }
          />
        ))}
        <Chip label={t("kit.buttons.disabled")} onPress={() => {}} disabled />
      </Row>
      <Row>
        <Chip
          label={t("kit.chips.pending")}
          tone="warning"
          size="sm"
          icon={{ name: "time-outline" }}
        />
        <Chip
          label={t("kit.chips.confirmed")}
          tone="success"
          size="sm"
          icon={{ name: "checkmark-circle" }}
        />
        <Chip label={t("kit.chips.heavy")} tone="danger" size="sm" />
        <Chip label={t("kit.chips.cancelled")} tone="neutral" size="sm" />
        <Chip
          label={t("states.verified")}
          tone="primary"
          size="sm"
          icon={{ name: "shield-checkmark" }}
        />
      </Row>
      <Row>
        <Badge label={3} />
        <Badge label={128} />
        <Badge label={t("states.new")} tone="accent" />
        <Badge label={t("states.verified")} tone="success" soft />
        <Badge label={t("states.optional")} tone="neutral" soft />
        <Badge dot />
        <Badge dot tone="primary" />
      </Row>
    </Section>
  );
}

function SegmentedSection() {
  const { t } = useTranslation("common");
  const [mode, setMode] = useState<"rider" | "driver">("rider");
  const [view, setView] = useState<"list" | "map">("map");
  return (
    <Section title={t("kit.sections.segmented")}>
      <View style={styles.stack}>
        <SegmentedControl
          options={[
            { value: "rider", label: t("kit.segments.rider") },
            { value: "driver", label: t("kit.segments.driver") },
          ]}
          value={mode}
          onChange={(value) => setMode(value)}
        />
        <SegmentedControl
          options={[
            {
              value: "list",
              label: t("kit.segments.list"),
              icon: { name: "list" },
            },
            {
              value: "map",
              label: t("kit.segments.map"),
              icon: { name: "map-outline" },
            },
          ]}
          value={view}
          onChange={(value) => setView(value)}
        />
      </View>
    </Section>
  );
}

function PeopleSection() {
  const { t } = useTranslation("common");
  const [stars, setStars] = useState(4);
  const riders = (
    ["rider1", "rider2", "rider3", "rider4", "rider5"] as const
  ).map((key, i) => ({
    name: t(`kit.people.${key}`),
    color: avatarColors[(i + 1) % avatarColors.length],
  }));
  return (
    <Section title={t("kit.sections.people")}>
      <Row>
        <Avatar
          name={t("kit.people.driver")}
          color={avatarColors[0]}
          size={64}
          verified
        />
        <Avatar
          name={t("kit.people.rider1")}
          color={avatarColors[3]}
          size={48}
        />
        <Avatar
          name={t("kit.people.rider3")}
          color={avatarColors[4]}
          size={40}
          verified
        />
        <Avatar
          name={t("kit.people.rider2")}
          color={avatarColors[6]}
          size={32}
        />
        <AvatarStack people={riders} />
      </Row>
      <Row>
        <Rating value={4.8} count={126} />
        <Rating value={4.2} count={9} size="sm" />
        <Rating value={null} size="sm" />
      </Row>
      <RatingInput value={stars} onChange={setStars} />
    </Section>
  );
}

function ListSection() {
  const { t } = useTranslation("common");
  const toast = useToast();
  const [reminders, setReminders] = useState(true);
  return (
    <Section title={t("kit.sections.lists")}>
      <Card variant="elevated" padding="xxs">
        <ListItem
          title={t("kit.list.home")}
          subtitle={t("kit.list.homeSub")}
          leading={<IconTile icon={{ name: "home" }} />}
          chevron
          onPress={() => toast.show({ message: t("kit.list.home") })}
        />
        <Divider inset={64} />
        <ListItem
          title={t("kit.list.work")}
          subtitle={t("kit.list.workSub")}
          leading={<IconTile icon={{ name: "briefcase" }} tone="accent" />}
          chevron
          onPress={() => {}}
        />
        <Divider inset={64} />
        <SwitchRow
          title={t("kit.list.reminders")}
          icon={{ name: "notifications-outline" }}
          value={reminders}
          onValueChange={setReminders}
        />
        <Divider inset={64} />
        <ListItem
          title={t("kit.list.delete")}
          leading={<IconTile icon={{ name: "trash-outline" }} tone="danger" />}
          destructive
          onPress={() => {}}
        />
      </Card>
    </Section>
  );
}

function FieldSection() {
  const { t } = useTranslation("common");
  const f = useFormat();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [phone, setPhone] = useState("0770 12");
  const [search, setSearch] = useState("");
  return (
    <Section title={t("kit.sections.fields")}>
      <View style={styles.stack}>
        <TextField
          label={t("kit.fields.name")}
          value={name}
          onChangeText={setName}
          hint={t("kit.fields.nameHint")}
          maxLength={40}
          counter
        />
        <TextField
          label={t("kit.fields.phone")}
          value={phone}
          onChangeText={setPhone}
          direction="ltr"
          keyboardType="phone-pad"
          leading={
            <Text variant="body" color="textSecondary" tabular>
              {isolateLTR(f.digits(COUNTRY_DIAL_CODE))}
            </Text>
          }
          error={t("kit.fields.phoneError")}
        />
        <TextField
          label={t("kit.fields.note")}
          value={note}
          onChangeText={setNote}
          placeholder={t("kit.fields.notePlaceholder")}
          multiline
          maxLength={140}
          counter
        />
        <TextField
          value={search}
          onChangeText={setSearch}
          placeholder={t("kit.fields.search")}
          leading={<Icon name="search" size={20} color="textSecondary" />}
          accessibilityLabel={t("kit.fields.search")}
        />
      </View>
    </Section>
  );
}

function ControlSection() {
  const { t } = useTranslation("common");
  const [vibrate, setVibrate] = useState(true);
  const [reports, setReports] = useState(false);
  const [seats, setSeats] = useState(2);
  return (
    <Section title={t("kit.sections.controls")}>
      <Card variant="elevated" padding="xxs">
        <SwitchRow
          title={t("kit.controls.vibrate")}
          subtitle={t("kit.controls.vibrateSub")}
          icon={{ name: "phone-portrait-outline" }}
          value={vibrate}
          onValueChange={setVibrate}
        />
        <Divider inset={64} />
        <SwitchRow
          title={t("kit.controls.reports")}
          icon={{ name: "alert-circle-outline" }}
          value={reports}
          onValueChange={setReports}
        />
        <Divider inset={64} />
        <SwitchRow
          title={t("kit.controls.ghost")}
          icon={{ name: "eye-off-outline" }}
          value={false}
          onValueChange={() => {}}
          disabled
        />
      </Card>
      <Stepper
        label={t("kit.controls.seats")}
        value={seats}
        min={1}
        max={4}
        onChange={setSeats}
      />
    </Section>
  );
}

function CardSection() {
  const { t } = useTranslation("common");
  const toast = useToast();
  const f = useFormat();
  const riders = (["rider1", "rider2", "rider3"] as const).map((key, i) => ({
    name: t(`kit.people.${key}`),
    color: avatarColors[i + 2],
  }));
  return (
    <Section title={t("kit.sections.cards")}>
      <Card>
        <View style={styles.cardHead}>
          <Avatar
            name={t("kit.people.driver")}
            color={avatarColors[0]}
            size={48}
            verified
          />
          <View style={styles.flex}>
            <Text variant="bodyStrong">{t("kit.people.driver")}</Text>
            <Rating value={4.9} count={212} size="sm" />
          </View>
          <Chip label={t("kit.chips.confirmed")} tone="success" size="sm" />
        </View>
        <Divider style={styles.cardDivider} />
        <View style={styles.cardRow}>
          <Icon name="navigate-outline" size={18} color="textSecondary" />
          <Text variant="callout" style={styles.flex}>
            {t("kit.cards.trip")}
          </Text>
          <AvatarStack people={riders} size={28} />
        </View>
        <View style={styles.cardRow}>
          <Icon name="time-outline" size={18} color="textSecondary" />
          <Text
            variant="callout"
            color="textSecondary"
            tabular
            style={styles.flex}
          >
            {f.tripTime("07:30")}
          </Text>
        </View>
        <View style={styles.cardRow}>
          <Icon
            name="chatbubble-ellipses-outline"
            size={18}
            color="textSecondary"
          />
          <Text variant="callout" color="textSecondary" style={styles.flex}>
            {t("kit.cards.price")}
          </Text>
        </View>
      </Card>
      <Row wrap={false}>
        <Card variant="outlined" style={styles.flex}>
          <Text variant="callout">{t("kit.cards.outlined")}</Text>
        </Card>
        <Card variant="filled" style={styles.flex}>
          <Text variant="callout">{t("kit.cards.filled")}</Text>
        </Card>
      </Row>
      <Card
        onPress={() =>
          toast.show({ message: t("kit.cards.pressable"), tone: "success" })
        }
        accessibilityLabel={t("kit.cards.pressable")}
      >
        <View style={styles.cardRow}>
          <IconTile icon={{ name: "hand-left-outline" }} />
          <Text variant="bodyStrong" style={styles.flex}>
            {t("kit.cards.pressable")}
          </Text>
          <Icon
            name="chevron-forward"
            size={20}
            color="textTertiary"
            flipInRTL
          />
        </View>
      </Card>
    </Section>
  );
}

function BannerSection() {
  const { t } = useTranslation("common");
  const toast = useToast();
  return (
    <Section title={t("kit.sections.banners")}>
      <View style={styles.stack}>
        <Banner message={t("kit.banners.info")} />
        <Banner message={t("kit.banners.warning")} tone="warning" />
        <Banner message={t("kit.banners.danger")} tone="danger" />
        <Banner message={t("kit.banners.success")} tone="success" />
        <Banner
          message={t("states.offline")}
          tone="neutral"
          icon={{ name: "cloud-offline-outline" }}
          action={{
            label: t("actions.retry"),
            onPress: () => toast.show({ message: t("states.loading") }),
          }}
        />
      </View>
    </Section>
  );
}

function ProgressSection() {
  const { t } = useTranslation("common");
  const [step, setStep] = useState(1);
  return (
    <Section title={t("kit.sections.progress")}>
      <View style={styles.stack}>
        <ProgressBar
          value={step / 4}
          accessibilityLabel={t("kit.sections.progress")}
        />
        <ProgressBar value={0.6} tone="accent" />
        <ProgressBar value={1} tone="success" height={6} />
        <Row>
          <Button
            title={t("actions.next")}
            size="sm"
            variant="secondary"
            onPress={() => setStep((s) => (s % 4) + 1)}
          />
        </Row>
      </View>
    </Section>
  );
}

function StateSection() {
  const { t } = useTranslation("common");
  const toast = useToast();
  return (
    <Section title={t("kit.sections.states")}>
      <Card variant="elevated">
        <View style={styles.stackTight}>
          <Skeleton height={20} width="60%" />
          <Skeleton height={14} width="90%" />
          <Skeleton height={120} radius={radius.lg} />
        </View>
      </Card>
      <Card variant="elevated">
        <SkeletonList rows={3} avatar />
      </Card>
      <Card variant="elevated">
        <EmptyState
          illustration="rides"
          title={t("kit.states.emptyTitle")}
          message={t("kit.states.emptyMessage")}
          action={{ label: t("kit.states.emptyAction"), onPress: () => {} }}
        />
      </Card>
      <Card variant="elevated">
        <ErrorState
          error={NETWORK_ERROR}
          onRetry={() => toast.show({ message: t("states.loading") })}
        />
      </Card>
      <Card variant="elevated">
        <ErrorState error={UNKNOWN_ERROR} onRetry={() => {}} />
      </Card>
    </Section>
  );
}

function OverlaySection() {
  const { t } = useTranslation("common");
  const toast = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const actionSheet = useActionSheet();
  const [sheet, setSheet] = useState<"none" | "auto" | "full">("none");
  const [answer, setAnswer] = useState<string | null>(null);

  const askConfirm = async () => {
    const ok = await confirm({
      title: t("kit.overlays.confirmTitle"),
      message: t("kit.overlays.confirmMessage"),
      confirmLabel: t("kit.overlays.confirmOk"),
      cancelLabel: t("kit.overlays.confirmKeep"),
      destructive: true,
    });
    setAnswer(ok ? t("kit.overlays.yes") : t("kit.overlays.no"));
  };
  const askPrompt = async () => {
    const reason = await prompt({
      title: t("kit.overlays.promptTitle"),
      message: t("kit.overlays.promptMessage"),
      confirmLabel: t("actions.send"),
      choices: [
        t("kit.overlays.reason1"),
        t("kit.overlays.reason2"),
        t("kit.overlays.reason3"),
      ],
      maxLength: 200,
    });
    setAnswer(reason ?? t("kit.overlays.none"));
  };
  const showActions = () =>
    actionSheet.show({
      title: t("kit.overlays.actionsTitle"),
      options: [
        {
          label: t("kit.overlays.viewProfile"),
          icon: { name: "person-circle-outline" },
          onPress: () => setAnswer(t("kit.overlays.viewProfile")),
        },
        {
          label: t("kit.overlays.mute"),
          icon: { name: "notifications-off-outline" },
          onPress: () => setAnswer(t("kit.overlays.mute")),
        },
        {
          label: t("kit.overlays.block"),
          icon: { name: "ban-outline" },
          destructive: true,
          onPress: () => setAnswer(t("kit.overlays.block")),
        },
      ],
    });

  return (
    <Section title={t("kit.sections.overlays")}>
      <Row>
        <Button
          title={t("kit.overlays.toast")}
          size="sm"
          variant="secondary"
          onPress={() =>
            toast.show({
              message: t("kit.overlays.toastMessage"),
              tone: "success",
            })
          }
          testID="kit-toast"
        />
        <Button
          title={t("kit.overlays.toastWarning")}
          size="sm"
          variant="secondary"
          onPress={() =>
            toast.show({
              message: t("kit.overlays.toastWarning"),
              tone: "warning",
            })
          }
        />
        <Button
          title={t("kit.overlays.toastError")}
          size="sm"
          variant="secondary"
          onPress={() =>
            toast.show({
              message: t("kit.overlays.toastError"),
              tone: "danger",
              action: { label: t("actions.retry"), onPress: () => {} },
            })
          }
        />
      </Row>
      <Row>
        <Button
          title={t("kit.overlays.sheet")}
          size="sm"
          variant="secondary"
          onPress={() => setSheet("auto")}
          testID="kit-sheet"
        />
        <Button
          title={t("kit.overlays.sheetFull")}
          size="sm"
          variant="secondary"
          onPress={() => setSheet("full")}
        />
        <Button
          title={t("kit.overlays.confirm")}
          size="sm"
          variant="secondary"
          onPress={() => void askConfirm()}
          testID="kit-confirm"
        />
        <Button
          title={t("kit.overlays.prompt")}
          size="sm"
          variant="secondary"
          onPress={() => void askPrompt()}
          testID="kit-prompt"
        />
        <Button
          title={t("kit.overlays.actions")}
          size="sm"
          variant="secondary"
          onPress={showActions}
          testID="kit-actions"
        />
      </Row>
      <Text variant="callout" color="textSecondary">
        {t("kit.overlays.result", { value: answer ?? t("kit.overlays.none") })}
      </Text>

      <Sheet
        visible={sheet === "auto"}
        onClose={() => setSheet("none")}
        title={t("kit.overlays.sheetTitle")}
        footer={
          <Button
            title={t("actions.done")}
            onPress={() => setSheet("none")}
            fullWidth
          />
        }
        testID="kit-sheet-auto"
      >
        <Text variant="body" color="textSecondary">
          {t("kit.overlays.sheetBody")}
        </Text>
        <Row>
          <Chip
            label={t("kit.chips.heavy")}
            onPress={() => {}}
            selected
            icon={{ name: "car-multiple", set: "mci" }}
          />
          <Chip
            label={t("kit.buttons.accent")}
            onPress={() => {}}
            icon={{ name: "police-badge", set: "mci" }}
          />
          <Chip
            label={t("kit.panel.title")}
            onPress={() => {}}
            icon={{ name: "traffic-cone", set: "mci" }}
          />
        </Row>
      </Sheet>
      <Sheet
        visible={sheet === "full"}
        onClose={() => setSheet("none")}
        title={t("kit.overlays.sheetFull")}
        snap="full"
      >
        {(["home", "work", "reminders", "delete"] as const).map((key) => (
          <ListItem
            key={key}
            title={t(`kit.list.${key}`)}
            leading={<IconTile icon={{ name: "location-outline" }} />}
            onPress={() => setSheet("none")}
          />
        ))}
        <SkeletonList rows={6} avatar />
      </Sheet>
    </Section>
  );
}

function PanelSection() {
  const { t } = useTranslation("common");
  const theme = useTheme();
  return (
    <Section title={t("kit.sections.panel")}>
      <View
        style={[
          styles.mapBox,
          {
            backgroundColor: theme.colors.surfaceAlt,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <View
          style={[
            styles.road,
            styles.roadA,
            { backgroundColor: theme.colors.surface },
          ]}
        />
        <View
          style={[
            styles.road,
            styles.roadB,
            { backgroundColor: theme.colors.surface },
          ]}
        />
        <View
          style={[styles.route, { backgroundColor: theme.colors.primary }]}
        />
        <FloatingPanel position="top">
          <View style={styles.cardRow}>
            <IconTile icon={{ name: "police-badge", set: "mci" }} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">{t("kit.panel.title")}</Text>
              <Text variant="callout" color="textSecondary">
                {t("kit.panel.body")}
              </Text>
            </View>
          </View>
        </FloatingPanel>
      </View>
    </Section>
  );
}

function HeaderSection() {
  const { t } = useTranslation("common");
  const theme = useTheme();
  const toast = useToast();
  return (
    <Section title={t("kit.sections.header")}>
      <View
        style={[
          styles.headerBox,
          {
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.bg,
          },
        ]}
      >
        <ScreenHeader
          title={t("kit.header.title")}
          subtitle={t("kit.header.subtitle")}
          back={() => toast.show({ message: t("actions.back") })}
          trailing={
            <IconButton
              icon={{ name: "ellipsis-horizontal" }}
              variant="plain"
              accessibilityLabel={t("actions.moreOptions")}
              onPress={() => {}}
            />
          }
        />
      </View>
    </Section>
  );
}

function IllustrationSection() {
  const { t } = useTranslation("common");
  return (
    <Section title={t("kit.sections.illustrations")}>
      <View style={styles.illustrations}>
        {ILLUSTRATION_NAMES.map((name) => (
          <View key={name} style={styles.illustration}>
            <Illustration name={name} size={96} />
            <Text variant="caption" color="textSecondary" align="center">
              {t(`kit.illustrations.${name}`)}
            </Text>
          </View>
        ))}
      </View>
    </Section>
  );
}

function FormatSection() {
  const { t } = useTranslation("common");
  const f = useFormat();
  const rows: { label: string; value: string }[] = [
    {
      label: t("kit.formats.distance"),
      value: f.join([f.distance(260), f.distance(1234), f.distance(15400)]),
    },
    {
      label: t("kit.formats.duration"),
      value: f.join([f.duration(8 * 60), f.duration(65 * 60)]),
    },
    { label: t("kit.formats.clock"), value: f.clock(DEMO_NOW) },
    {
      label: t("kit.formats.day"),
      value: f.join([
        f.dayLabel("2026-12-06", DEMO_NOW),
        f.dayLabel("2026-12-09", DEMO_NOW),
      ]),
    },
    {
      label: t("kit.formats.ago"),
      value: f.relativeTime(FIVE_MINUTES_AGO, DEMO_NOW),
    },
    { label: t("kit.formats.price"), value: f.currency(15000) },
    { label: t("kit.formats.phone"), value: f.phone("+9647701234567") },
    { label: t("kit.formats.plate"), value: f.plate("12345 B") },
  ];
  return (
    <Section title={t("kit.sections.formats")}>
      <Card variant="elevated">
        {rows.map((row, i) => (
          <View key={row.label}>
            {i > 0 && <Divider style={styles.formatDivider} />}
            <View style={styles.formatRow}>
              <Text variant="callout" color="textSecondary">
                {row.label}
              </Text>
              <Text
                variant="bodyStrong"
                tabular
                align="end"
                style={styles.flex}
              >
                {row.value}
              </Text>
            </View>
          </View>
        ))}
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: spacing.xxl, paddingBottom: spacing.huge * 2 },
  section: { gap: spacing.md },
  stack: { gap: spacing.sm },
  stackTight: { gap: spacing.xs },
  gapTop: { marginTop: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  wrap: { flexWrap: "wrap" },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  swatch: { width: 76, gap: spacing.xxs, alignItems: "center" },
  swatchChip: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  cardDivider: { marginVertical: spacing.sm },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  mapBox: {
    height: 200,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  road: { position: "absolute" },
  roadA: { top: 120, start: 0, end: 0, height: 14 },
  roadB: { top: 0, bottom: 0, start: 96, width: 14 },
  route: {
    position: "absolute",
    top: 124,
    start: 100,
    end: 0,
    height: 6,
    borderRadius: 3,
  },
  headerBox: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    paddingBottom: spacing.xs,
  },
  illustrations: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  illustration: { width: 104, alignItems: "center", gap: spacing.xxs },
  formatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  formatDivider: { marginVertical: spacing.xxs },
});
