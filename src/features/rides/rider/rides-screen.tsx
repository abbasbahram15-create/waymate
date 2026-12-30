import { router } from "expo-router";
import { useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, ScrollView, StyleSheet, View } from "react-native";

import {
  Banner,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Icon,
  IconTile,
  Screen,
  ScreenHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  useToast,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import {
  requestLocationPermission,
  useCurrentPosition,
  useLocationTracking,
} from "@/services/location";
import { useMe, useNearbyDrivers } from "@/services/queries";
import type { DriverSummary } from "@/services/types";
import { useLocationStore } from "@/stores/location-store";
import { useSessionStore } from "@/stores/session-store";
import { useTheme } from "@/theme";
import { layout, spacing } from "@/theme/tokens";

import { DriverHome } from "../driver/driver-home";
import { DriverCard } from "../shared/driver-card";
import { DriversMap } from "./drivers-map";
import {
  activeFilterCount,
  defaultFilters,
  toNearbyQuery,
  type RideFilters,
} from "./filters";
import { FiltersSheet } from "./filters-sheet";
import { UpcomingStrip } from "./upcoming-strip";

type RidesView = "rider" | "driver";
type ListMode = "list" | "map";

const EDGES = ["top"] as const;

/** The Rides tab: Rider | Driver segment (driver only after setup), upcoming rides, drivers near me. */
export function RidesScreen() {
  const { t } = useTranslation("rides");
  const me = useMe();
  const driverMode = useSessionStore((s) => s.driverMode);
  const setDriverMode = useSessionStore((s) => s.setDriverMode);
  const hasDriver = me.data?.hasDriverProfile === true;
  const view: RidesView = hasDriver && driverMode ? "driver" : "rider";

  return (
    <Screen edges={[...EDGES]} padded={false}>
      <ScreenHeader title={t("title")} large />
      {hasDriver && (
        <View style={styles.segment}>
          <SegmentedControl<RidesView>
            testID="rides-segment"
            options={[
              {
                value: "rider",
                label: t("segment.rider"),
                icon: { name: "person-outline" },
              },
              {
                value: "driver",
                label: t("segment.driver"),
                icon: { name: "car-sport-outline" },
              },
            ]}
            value={view}
            onChange={(next) => setDriverMode(next === "driver")}
          />
        </View>
      )}
      {view === "driver" ? (
        <DriverHome />
      ) : (
        <RiderBody hasDriverProfile={hasDriver} meLoaded={!me.isPending} />
      )}
    </Screen>
  );
}

function RiderBody({
  hasDriverProfile,
  meLoaded,
}: {
  hasDriverProfile: boolean;
  meLoaded: boolean;
}) {
  const { t } = useTranslation("rides");
  const f = useFormat();
  const theme = useTheme();
  const toast = useToast();
  const me = useMe();
  const fix = useCurrentPosition();
  const permission = useLocationStore((s) => s.permission);
  useLocationTracking();

  const [filters, setFilters] = useState<RideFilters>(() => defaultFilters());
  const [mode, setMode] = useState<ListMode>("list");
  const [sheet, setSheet] = useState(false);

  const home = me.data?.homePlace?.location ?? null;
  const center = filters.near === "home" && home ? home : fix.coords;
  const drivers = useNearbyDrivers(toNearbyQuery(filters, center));
  const list: DriverSummary[] = [...(drivers.data ?? [])].sort(
    (a, b) => a.distanceM - b.distanceM,
  );
  const count = activeFilterCount(filters);
  const puck =
    filters.near === "current" && fix.source !== "default" ? fix.coords : null;

  const changeNear = (near: RideFilters["near"]) => {
    if (near === "home" && !home) {
      toast.show({
        message: t("near.setHome"),
        tone: "neutral",
        action: {
          label: t("near.setHomeAction"),
          onPress: () => router.push("/settings/places"),
        },
      });
      return;
    }
    setFilters((prev) => ({ ...prev, near }));
  };

  const header = (
    <View style={styles.headerStack}>
      <UpcomingStrip />
      {meLoaded && !hasDriverProfile && (
        <Card
          variant="filled"
          padding="md"
          onPress={() => router.push("/driver/setup")}
          accessibilityLabel={t("becomeDriver.action")}
        >
          <View style={styles.become}>
            <IconTile
              icon={{ name: "car-sport", set: "ion" }}
              tone="accent"
              size={44}
            />
            <View style={styles.becomeText}>
              <Text variant="bodyStrong">{t("becomeDriver.title")}</Text>
              <Text variant="callout" color="textSecondary">
                {t("becomeDriver.message")}
              </Text>
              <Text variant="callout" weight="700" color="primary">
                {t("becomeDriver.action")}
              </Text>
            </View>
            <Icon
              name="chevron-forward"
              size={18}
              color="textTertiary"
              flipInRTL
            />
          </View>
        </Card>
      )}
      <View style={styles.titleRow}>
        <View style={styles.titleText}>
          <Text variant="headline" accessibilityRole="header">
            {t("near.title")}
          </Text>
          {drivers.data && (
            <Text variant="caption" color="textSecondary">
              {t("list.count", {
                count: list.length,
                n: f.number(list.length),
              })}
            </Text>
          )}
        </View>
        <View style={styles.viewToggle}>
          <SegmentedControl<ListMode>
            testID="rides-view"
            options={[
              { value: "list", label: t("view.list") },
              { value: "map", label: t("view.map") },
            ]}
            value={mode}
            onChange={setMode}
          />
        </View>
      </View>
      <SegmentedControl<RideFilters["near"]>
        testID="rides-near"
        options={[
          {
            value: "current",
            label: t("near.current"),
            icon: { name: "locate-outline" },
          },
          {
            value: "home",
            label: t("near.home"),
            icon: { name: "home-outline" },
          },
        ]}
        value={filters.near}
        onChange={changeNear}
      />
      {permission !== "granted" && (
        <Banner
          tone="primary"
          icon={{ name: "location-outline" }}
          message={t("near.locationOff")}
          action={{
            label: t("near.allow"),
            onPress: () => void requestLocationPermission(),
          }}
        />
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        <Chip
          label={
            count > 0
              ? `${t("filters.button")} · ${f.number(count)}`
              : t("filters.button")
          }
          icon={{ name: "options-outline" }}
          selected={count > 0}
          onPress={() => setSheet(true)}
          testID="rides-filters"
        />
        <Chip label={f.dayLabel(filters.day)} onPress={() => setSheet(true)} />
        {filters.timeOfDay !== "any" && (
          <Chip
            label={t(`filters.timeOfDay.${filters.timeOfDay}`)}
            onPress={() => setSheet(true)}
          />
        )}
        {filters.minSeats > 1 && (
          <Chip
            label={t("filters.seatsChip", { n: f.number(filters.minSeats) })}
            onPress={() => setSheet(true)}
          />
        )}
        {filters.verifiedOnly && (
          <Chip
            label={t("verified.badge")}
            icon={{ name: "shield-checkmark-outline" }}
            onPress={() => setSheet(true)}
          />
        )}
      </ScrollView>
      {drivers.isError && drivers.data && (
        <Banner
          tone="warning"
          message={t("list.staleBanner")}
          action={{
            label: t("list.retry"),
            onPress: () => void drivers.refetch(),
          }}
        />
      )}
      {mode === "map" && drivers.data && (
        <DriversMap drivers={list} center={center} puck={puck} />
      )}
    </View>
  );

  let empty: ReactElement | undefined;
  if (drivers.isPending)
    empty = <SkeletonList rows={3} avatar style={styles.skeleton} />;
  else if (drivers.isError && !drivers.data)
    empty = (
      <ErrorState
        error={drivers.error}
        onRetry={() => void drivers.refetch()}
      />
    );
  else if (list.length === 0)
    empty = (
      <EmptyState
        illustration="search"
        title={t("list.emptyTitle")}
        message={t("list.emptyMessage")}
        action={{ label: t("list.emptyAction"), onPress: () => setSheet(true) }}
      />
    );

  return (
    <>
      <FlatList
        data={mode === "list" ? list : []}
        keyExtractor={(item) => item.driver.userId}
        renderItem={({ item }) => (
          <DriverCard
            summary={item}
            onPress={() =>
              router.push({
                pathname: "/drivers/[id]",
                params: { id: item.driver.userId },
              })
            }
            onTripPress={(id) =>
              router.push({ pathname: "/trips/[id]", params: { id } })
            }
          />
        )}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={[
          styles.content,
          { backgroundColor: theme.colors.bg },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        testID="rides-list"
      />
      <FiltersSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        filters={filters}
        onChange={setFilters}
      />
    </>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  segment: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.sm,
  },
  content: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.huge,
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
  },
  headerStack: { gap: spacing.sm, paddingBottom: spacing.sm },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  titleText: { flexShrink: 1 },
  viewToggle: { width: 140 },
  chips: { gap: spacing.xs, paddingEnd: spacing.md },
  become: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  becomeText: { flex: 1, gap: 2 },
  separator: { height: spacing.sm },
  skeleton: { paddingTop: spacing.xs },
});
