import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  AppMap,
  MAP_PIN_ANCHOR,
  MapPin,
  type AppMapHandle,
} from "@/components/map";
import { PRIVACY_GRID_M } from "@/config/app";
import type { BaseKind, LatLng } from "@/services/types";
import { useTheme } from "@/theme";
import { snapToGrid } from "@/utils/privacy";

import { areaCircles } from "../../shared/area-circles";

/** The soft circle riders see around a base (same size the backend publishes). */
export const BASE_AREA_RADIUS_M = 600;

export interface BasePinMapProps {
  kind: BaseKind;
  /** Where the pin is, or null to show the map before anything is set. */
  point: LatLng | null;
  /** Where to look when there is no pin yet. */
  fallback: LatLng;
  onPick: (point: LatLng) => void;
  height?: number;
}

/**
 * A map to place a home or work pin. The pin is the exact point (only the driver sees it); the circle under it
 * is what riders will see: grid-snapped and soft.
 */
export function BasePinMap({
  kind,
  point,
  fallback,
  onPick,
  height = 260,
}: BasePinMapProps) {
  const theme = useTheme();
  const { t } = useTranslation("rides");
  const mapRef = useRef<AppMapHandle>(null);
  const target = point ?? fallback;
  useEffect(() => {
    mapRef.current?.animateCamera(
      { center: { latitude: target.latitude, longitude: target.longitude } },
      { durationMs: 300 },
    );
  }, [target.latitude, target.longitude]);

  const circles = point
    ? areaCircles(
        [
          {
            kind,
            areaName: "",
            approxCenter: snapToGrid(point, PRIVACY_GRID_M.driverBase),
            approxRadiusM: BASE_AREA_RADIUS_M,
          },
        ],
        theme.colors,
        {
          idPrefix: "setup",
          emphasis: "strong",
        },
      )
    : [];
  const color = kind === "home" ? theme.colors.primary : theme.colors.accent;
  const iconColor =
    kind === "home" ? theme.colors.onPrimary : theme.colors.onAccent;

  return (
    <View
      style={[
        styles.frame,
        {
          height,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg,
        },
      ]}
      accessibilityLabel={t("driver.setup.bases.mapLabel", {
        kind: t(
          kind === "home"
            ? "driver.setup.bases.home"
            : "driver.setup.bases.work",
        ),
      })}
    >
      <AppMap
        ref={mapRef}
        testID="base-pin-map"
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: target, zoom: 13.6 }}
        colorScheme={theme.scheme}
        circles={circles}
        markers={
          point
            ? [
                {
                  id: "base-pin",
                  coordinate: point,
                  anchor: MAP_PIN_ANCHOR,
                  version: `${kind}-${theme.scheme}`,
                  render: () => (
                    <MapPin
                      icon={{
                        set: "ion",
                        name: kind === "home" ? "home" : "briefcase",
                      }}
                      color={color}
                      iconColor={iconColor}
                      size="lg"
                    />
                  ),
                },
              ]
            : []
        }
        onPress={onPick}
        onLongPress={onPick}
        rotateEnabled={false}
        pitchEnabled={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: "hidden", borderWidth: 1 },
});
