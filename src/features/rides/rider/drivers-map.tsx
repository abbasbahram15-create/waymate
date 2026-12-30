import { router } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";

import { AppMap, type AppMapHandle } from "@/components/map";
import { Chip, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import type { DriverSummary, LatLng } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";
import { distanceM } from "@/utils/geo";

import { areaCircles } from "../shared/area-circles";
import { DriverCard } from "../shared/driver-card";
import { personFirstName, personName } from "../shared/person";

const MAP_HEIGHT = 300;

export interface DriversMapProps {
  drivers: DriverSummary[];
  center: LatLng;
  /** The rider's own position, when it is a real fix. */
  puck?: LatLng | null;
}

/**
 * Drivers as soft area circles only (never a point on a driver). Tapping inside a circle, or a card below, selects a driver.
 */
export function DriversMap({ drivers, center, puck }: DriversMapProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation("rides");
  const mapRef = useRef<AppMapHandle>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = drivers.find((d) => d.driver.userId === selectedId) ?? null;

  const circles = drivers.flatMap((d) =>
    areaCircles(d.driver.bases, theme.colors, {
      idPrefix: d.driver.userId,
      emphasis:
        selected == null
          ? "normal"
          : d.driver.userId === selected.driver.userId
            ? "strong"
            : "faint",
    }),
  );

  const select = (id: string | null) => {
    setSelectedId(id);
    const summary = drivers.find((d) => d.driver.userId === id);
    const base =
      summary?.driver.bases.find((b) => b.kind === summary.nearestBase) ??
      summary?.driver.bases[0];
    if (base)
      mapRef.current?.animateCamera(
        { center: base.approxCenter, zoom: 13.5 },
        { durationMs: 450 },
      );
  };

  const onMapPress = (point: LatLng) => {
    const hit = drivers.find((d) =>
      d.driver.bases.some(
        (b) => distanceM(point, b.approxCenter) <= b.approxRadiusM,
      ),
    );
    setSelectedId(hit ? hit.driver.userId : null);
  };

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.mapFrame,
          { borderColor: theme.colors.border, borderRadius: theme.radius.lg },
        ]}
      >
        <AppMap
          ref={mapRef}
          testID="drivers-map"
          style={StyleSheet.absoluteFill}
          initialCamera={{ center, zoom: 12.5 }}
          colorScheme={theme.scheme}
          circles={circles}
          userLocation={puck ? { coordinate: puck } : null}
          onPress={onMapPress}
          onReady={() => {
            const points = [
              center,
              ...drivers.flatMap((d) =>
                d.driver.bases.map((b) => b.approxCenter),
              ),
            ];
            mapRef.current?.fitToCoordinates(points, {
              padding: { top: 28, bottom: 28, left: 28, right: 28 },
              maxZoom: 13.5,
              animated: false,
            });
          }}
        />
        <View
          style={[
            styles.legend,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <LegendDot color={theme.colors.primary} label={t("map.legendHome")} />
          <LegendDot color={theme.colors.accent} label={t("map.legendWork")} />
        </View>
      </View>
      <Text variant="caption" color="textSecondary">
        {t("map.note")}
      </Text>
      {drivers.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
        >
          {drivers.map((d) => {
            const name = personName(d.driver.profile, f.language);
            return (
              <Chip
                key={d.driver.userId}
                label={f.join([
                  personFirstName(d.driver.profile, f.language) || name,
                  f.distance(d.distanceM, { approximate: true }),
                ])}
                selected={d.driver.userId === selectedId}
                onPress={() =>
                  select(
                    d.driver.userId === selectedId ? null : d.driver.userId,
                  )
                }
              />
            );
          })}
        </ScrollView>
      )}
      {selected && (
        <DriverCard
          summary={selected}
          selected
          onPress={() =>
            router.push({
              pathname: "/drivers/[id]",
              params: { id: selected.driver.userId },
            })
          }
          onTripPress={(id) =>
            router.push({ pathname: "/trips/[id]", params: { id } })
          }
        />
      )}
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text variant="caption" weight="600">
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  mapFrame: { height: MAP_HEIGHT, overflow: "hidden", borderWidth: 1 },
  legend: {
    position: "absolute",
    bottom: spacing.xs,
    start: spacing.xs,
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  strip: { gap: spacing.sm, paddingVertical: spacing.xxs },
});
