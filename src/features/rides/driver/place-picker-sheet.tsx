import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  AppMap,
  MAP_PIN_ANCHOR,
  MapPin,
  type AppMapHandle,
} from "@/components/map";
import {
  Banner,
  Button,
  Icon,
  ListItem,
  Sheet,
  Text,
  TextField,
} from "@/components/ui";
import { useCurrentPosition } from "@/services/location";
import { usePlaceSearch, useReverseGeocode } from "@/services/queries";
import type { LatLng, TripEndpoint } from "@/services/types";
import { useTheme } from "@/theme";
import { spacing } from "@/theme/tokens";

export interface PlacePickerSheetProps {
  visible: boolean;
  onClose: () => void;
  onPick: (endpoint: TripEndpoint) => void;
  title: string;
}

/** Search a place by name, or drop a pin on the map. */
export function PlacePickerSheet({
  visible,
  onClose,
  onPick,
  title,
}: PlacePickerSheetProps) {
  const { t } = useTranslation("rides");
  const theme = useTheme();
  const fix = useCurrentPosition();
  const [query, setQuery] = useState("");
  const [mapMode, setMapMode] = useState(false);
  const [pin, setPin] = useState<LatLng | null>(null);
  const search = usePlaceSearch(query, { near: fix.coords, limit: 8 });
  const pinned = useReverseGeocode(pin);
  const mapRef = useRef<AppMapHandle>(null);
  useEffect(() => {
    if (pin)
      mapRef.current?.animateCamera({ center: pin }, { durationMs: 250 });
  }, [pin]);

  const close = () => {
    setQuery("");
    setMapMode(false);
    setPin(null);
    onClose();
  };
  const choose = (endpoint: TripEndpoint) => {
    onPick(endpoint);
    close();
  };
  const places = search.data?.places ?? [];

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={title}
      snap="full"
      testID="place-picker"
    >
      <View style={styles.body}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder={t("driver.postTrip.searchPlaceholder")}
          leading={
            <Icon name="search" size={20} color={theme.colors.textTertiary} />
          }
          returnKeyType="search"
          testID="place-search"
          accessibilityLabel={t("driver.postTrip.searchPlaceholder")}
        />
        {search.data?.offline && (
          <Banner tone="warning" message={t("driver.postTrip.searchOffline")} />
        )}
        {places.map((place) => (
          <ListItem
            key={place.id}
            title={place.name}
            subtitle={place.address ?? place.city}
            leading={
              <Icon
                name="location-outline"
                size={22}
                color={theme.colors.primary}
              />
            }
            onPress={() =>
              choose({ label: place.name, location: place.location })
            }
          />
        ))}
        {query.trim().length >= 2 &&
          !search.isFetching &&
          places.length === 0 && (
            <Text variant="callout" color="textSecondary" align="center">
              {t("driver.postTrip.noResults")}
            </Text>
          )}

        <Button
          title={
            mapMode
              ? t("driver.postTrip.searchPlaceholder")
              : t("driver.postTrip.pickOnMap")
          }
          icon={{ name: mapMode ? "search" : "map-outline" }}
          variant="secondary"
          onPress={() => setMapMode((m) => !m)}
          fullWidth
          testID="place-map-toggle"
        />
        {mapMode && (
          <View style={styles.mapBlock}>
            <View
              style={[
                styles.frame,
                {
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.lg,
                },
              ]}
            >
              <AppMap
                ref={mapRef}
                testID="place-map"
                style={StyleSheet.absoluteFill}
                initialCamera={{ center: pin ?? fix.coords, zoom: 13.5 }}
                colorScheme={theme.scheme}
                markers={
                  pin
                    ? [
                        {
                          id: "destination",
                          coordinate: pin,
                          anchor: MAP_PIN_ANCHOR,
                          version: theme.scheme,
                          render: () => (
                            <MapPin
                              icon={{ set: "ion", name: "flag" }}
                              color={theme.colors.accent}
                              iconColor={theme.colors.onAccent}
                              size="lg"
                            />
                          ),
                        },
                      ]
                    : []
                }
                onPress={setPin}
                onLongPress={setPin}
                rotateEnabled={false}
                pitchEnabled={false}
              />
            </View>
            <Text variant="caption" color="textSecondary">
              {t("driver.postTrip.pickMapHint")}
            </Text>
            <Button
              title={t("driver.postTrip.usePoint")}
              disabled={!pin}
              onPress={() =>
                pin &&
                choose({
                  label:
                    pinned.data?.name ?? t("driver.postTrip.mapPointLabel"),
                  location: pin,
                })
              }
              fullWidth
              testID="place-use-point"
            />
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm, paddingBottom: spacing.md },
  mapBlock: { gap: spacing.xs },
  frame: { height: 240, overflow: "hidden", borderWidth: 1 },
});
