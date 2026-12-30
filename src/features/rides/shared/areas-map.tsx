import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  AppMap,
  boundsCenter,
  boundsOf,
  destinationPoint,
  type AppMapHandle,
} from "@/components/map";
import { Text } from "@/components/ui";
import type { DriverBase, LatLng } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

import { areaCircles } from "./area-circles";

/** A small, fixed map of a driver's approximate areas (circles only), with the area names under it. */
export function AreasMap({
  bases,
  height = 180,
}: {
  bases: readonly DriverBase[];
  height?: number;
}) {
  const theme = useTheme();
  const { t } = useTranslation("rides");
  const mapRef = useRef<AppMapHandle>(null);
  if (bases.length === 0) return null;

  const edge: LatLng[] = bases.flatMap((b) =>
    [0, 90, 180, 270].map((bearing) =>
      destinationPoint(b.approxCenter, b.approxRadiusM * 1.25, bearing),
    ),
  );
  const center = boundsCenter(boundsOf(edge));

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.frame,
          {
            height,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.lg,
          },
        ]}
      >
        <AppMap
          ref={mapRef}
          testID="areas-map"
          style={StyleSheet.absoluteFill}
          initialCamera={{ center, zoom: bases.length > 1 ? 11.5 : 13.2 }}
          colorScheme={theme.scheme}
          circles={areaCircles(bases, theme.colors)}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          onReady={() =>
            mapRef.current?.fitToCoordinates(edge, {
              padding: { top: 16, bottom: 16, left: 16, right: 16 },
              animated: false,
              maxZoom: 14.5,
            })
          }
        />
      </View>
      <View style={styles.legend}>
        {bases.map((base) => (
          <View key={base.kind} style={styles.legendItem}>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor:
                    base.kind === "home"
                      ? theme.colors.primary
                      : theme.colors.accent,
                },
              ]}
            />
            <Text variant="callout" weight="600">
              {t(base.kind === "home" ? "card.homeArea" : "card.workArea", {
                area: base.areaName,
              })}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  frame: { overflow: "hidden", borderWidth: 1 },
  legend: { gap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
