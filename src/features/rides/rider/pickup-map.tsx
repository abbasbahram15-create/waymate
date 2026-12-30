import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  AppMap,
  MAP_PIN_ANCHOR,
  MapPin,
  type AppMapHandle,
} from "@/components/map";
import type { LatLng } from "@/services/types";
import { useTheme } from "@/theme";

export interface PickupMapProps {
  pickup: LatLng;
  /** Tap or long-press moves the pin. Omit for a read-only map. */
  onPick?: (point: LatLng) => void;
  height?: number;
}

/** A small map with one saffron pin: the rider's own pickup point (exact, only they and an accepting driver see it). */
export function PickupMap({ pickup, onPick, height = 220 }: PickupMapProps) {
  const theme = useTheme();
  const { t } = useTranslation("rides");
  const mapRef = useRef<AppMapHandle>(null);
  useEffect(() => {
    mapRef.current?.animateCamera(
      { center: { latitude: pickup.latitude, longitude: pickup.longitude } },
      { durationMs: 300 },
    );
  }, [pickup.latitude, pickup.longitude]);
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
      accessibilityLabel={onPick ? t("booking.mapLabel") : t("booking.pickup")}
    >
      <AppMap
        ref={mapRef}
        testID="pickup-map"
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: pickup, zoom: 15.2 }}
        colorScheme={theme.scheme}
        markers={[
          {
            id: "pickup",
            coordinate: pickup,
            anchor: MAP_PIN_ANCHOR,
            version: `${theme.scheme}`,
            accessibilityLabel: t("booking.pin"),
            render: () => (
              <MapPin
                icon={{ set: "ion", name: "walk" }}
                color={theme.colors.accent}
                iconColor={theme.colors.onAccent}
                size="lg"
              />
            ),
          },
        ]}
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
