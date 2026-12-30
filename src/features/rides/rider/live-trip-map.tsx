import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  AppMap,
  CAR_GLYPH_ANCHOR,
  CarGlyph,
  MAP_PIN_ANCHOR,
  MapPin,
  type AppMapHandle,
} from "@/components/map";
import { Icon, Text } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import type { LatLng, LiveTripState } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

export interface LiveTripMapProps {
  live: LiveTripState;
  pickup: LatLng;
}

/** The trip day view: the driver's car and the rider's pickup pin, with the ETA to the pickup on top. */
export function LiveTripMap({ live, pickup }: LiveTripMapProps) {
  const theme = useTheme();
  const f = useFormat();
  const { t } = useTranslation("rides");
  const mapRef = useRef<AppMapHandle>(null);
  const car = live.driverLocation;

  useEffect(() => {
    if (!car) return;
    mapRef.current?.fitToCoordinates([car, pickup], {
      padding: { top: 56, bottom: 36, left: 40, right: 40 },
      maxZoom: 16,
      animated: true,
    });
  }, [car, pickup]);

  let caption: string | null = null;
  if (live.phase === "arrived_at_pickup") caption = t("status.live.arrived");
  else if (live.phase === "on_board") caption = t("status.live.onBoard");
  else if (live.phase === "driver_en_route" && live.etaToPickupS != null)
    caption = t("status.live.eta", { time: f.duration(live.etaToPickupS) });

  return (
    <View
      style={[
        styles.frame,
        { borderColor: theme.colors.border, borderRadius: theme.radius.lg },
      ]}
    >
      <AppMap
        ref={mapRef}
        testID="live-map"
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: car ?? pickup, zoom: 14.5 }}
        colorScheme={theme.scheme}
        rotateEnabled={false}
        pitchEnabled={false}
        markers={[
          {
            id: "pickup",
            coordinate: pickup,
            anchor: MAP_PIN_ANCHOR,
            version: theme.scheme,
            accessibilityLabel: t("status.live.you"),
            render: () => (
              <MapPin
                icon={{ set: "ion", name: "walk" }}
                color={theme.colors.accent}
                iconColor={theme.colors.onAccent}
                size="md"
              />
            ),
          },
          ...(car
            ? [
                {
                  id: "driver",
                  coordinate: car,
                  anchor: CAR_GLYPH_ANCHOR,
                  rotation: live.driverHeading,
                  flat: true,
                  version: theme.scheme,
                  zIndex: 3,
                  accessibilityLabel: t("status.live.driver"),
                  render: () => <CarGlyph kind="taxi" />,
                },
              ]
            : []),
        ]}
      />
      {caption && (
        <View
          style={[
            styles.eta,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
            theme.scheme === "light" && { boxShadow: theme.shadows.floating },
          ]}
          accessibilityLiveRegion="polite"
        >
          <Icon name="time-outline" size={18} color="primary" />
          <Text variant="bodyStrong">{caption}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: 260, overflow: "hidden", borderWidth: 1 },
  eta: {
    position: "absolute",
    top: spacing.xs,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
});
