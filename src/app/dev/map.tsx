/**
 * /dev/map — the map lab (demo builds only). Exercises the whole <AppMap> contract on every platform:
 * 50 report pins (tap to select, badges, faded, mine; bigger touch areas while driving), 5 car glyphs, a
 * route with casing plus a tappable alternative, 2 circles, the user puck (default with an accuracy halo when
 * standing, navigating during a simulated drive), and buttons for fit, animate, tilt and light/dark. It
 * depends on no app provider, so it works under any root layout. Dev tool: labels are English.
 * Query params (also used by scripts/web-check.mjs): `lang=en|ar|ckb`, `theme=light|dark`.
 */
import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, useLocalSearchParams } from "expo-router";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AppMap,
  CAR_GLYPH_ANCHOR,
  CarGlyph,
  MAP_PIN_ANCHOR,
  MapPin,
  destinationPoint,
  withAlpha,
  type AppMapHandle,
  type CameraState,
  type CarGlyphKind,
  type MapCircle,
  type MapIconSpec,
  type MapMarker,
  type MapPinSize,
  type MapPolyline,
} from "@/components/map";
import { IS_DEMO, RTL_LANGUAGES, SUPPORTED_LANGUAGES } from "@/config/app";
import { getFormat } from "@/i18n/format";
import type { LanguageCode, LatLng } from "@/services/types";
import { useSettingsStore } from "@/stores/settings-store";
import {
  layout,
  onReportColors,
  palette,
  radius,
  reportColors,
  shadows,
  spacing,
  typeScale,
  type ColorScheme,
} from "@/theme/tokens";
import { bearingDeg, lineLengthM, pointAlong } from "@/utils/geo";

// ---------------------------------------------------------------------------------------------------------
// Fixture data (deterministic, around Tahrir Square → Karrada, Baghdad)

const toLatLng = ([latitude, longitude]: readonly [
  number,
  number,
]): LatLng => ({ latitude, longitude });

/** Tahrir Square → Karrada along Saadoun Street (OpenStreetMap road geometry, simplified). */
const ROUTE: LatLng[] = (
  [
    [33.32868, 44.42092],
    [33.32854, 44.42074],
    [33.32809, 44.42125],
    [33.32779, 44.42042],
    [33.32661, 44.42097],
    [33.3262, 44.4211],
    [33.32611, 44.42103],
    [33.32632, 44.42044],
    [33.32635, 44.42022],
    [33.32592, 44.42111],
    [33.32541, 44.42141],
    [33.32183, 44.42309],
    [33.31728, 44.42532],
    [33.31574, 44.426],
    [33.31327, 44.42721],
    [33.30914, 44.42913],
    [33.30769, 44.42986],
    [33.30539, 44.43125],
    [33.30517, 44.43127],
    [33.30506, 44.43122],
    [33.30488, 44.43103],
    [33.30468, 44.43101],
    [33.30429, 44.43131],
    [33.30413, 44.43156],
    [33.30304, 44.43208],
    [33.30164, 44.42942],
    [33.30198, 44.42898],
  ] as const
).map(toLatLng);

/** A longer way round to the same place, for the grey alternative. */
const ALTERNATIVE: LatLng[] = (
  [
    [33.32868, 44.42092],
    [33.32854, 44.42074],
    [33.32809, 44.42125],
    [33.32779, 44.42042],
    [33.32661, 44.42097],
    [33.3262, 44.4211],
    [33.32611, 44.42103],
    [33.32632, 44.42044],
    [33.32635, 44.42022],
    [33.32603, 44.42094],
    [33.32584, 44.42119],
    [33.32183, 44.42309],
    [33.31728, 44.42532],
    [33.31528, 44.42622],
    [33.31564, 44.42701],
    [33.31759, 44.42958],
    [33.3179, 44.43019],
    [33.31752, 44.43059],
    [33.31427, 44.43365],
    [33.31225, 44.43065],
    [33.31119, 44.43186],
    [33.31082, 44.43222],
    [33.3107, 44.43225],
    [33.30914, 44.42913],
    [33.30769, 44.42986],
    [33.30539, 44.43125],
    [33.30517, 44.43127],
    [33.30506, 44.43122],
    [33.30488, 44.43103],
    [33.30468, 44.43101],
    [33.30429, 44.43131],
    [33.30413, 44.43156],
    [33.30304, 44.43208],
    [33.30164, 44.42942],
    [33.30198, 44.42898],
  ] as const
).map(toLatLng);

const START = ROUTE[0];
const DESTINATION = ROUTE[ROUTE.length - 1];
const ROUTE_LENGTH_M = lineLengthM(ROUTE);
/** The lab opens on the middle of the route; fixed so screenshots are comparable. */
const LAB_CENTER: LatLng = { latitude: 33.31516, longitude: 44.42615 };
const INITIAL_CAMERA: CameraState = {
  center: LAB_CENTER,
  zoom: 14,
  heading: 0,
  pitch: 0,
};
/** Space under the floating panels: fixed so the camera centre is predictable. */
const PANEL_TOP = 104;
const PANEL_BOTTOM = 132;
/** Height of the bottom button panel (buttons + its padding), so the recenter pill floats just above it. */
const BOTTOM_PANEL_HEIGHT = layout.minTouch + 2 * spacing.sm;
/** Below this pitch and heading (degrees) the map counts as flat and north-up. */
const FLAT_TOLERANCE_DEG = 1;

type ReportKind = keyof typeof reportColors;
const REPORT_KINDS: readonly ReportKind[] = [
  "traffic",
  "police",
  "accident",
  "hazard",
  "checkpoint",
  "closure",
];
const REPORT_ICONS: Record<ReportKind, MapIconSpec> = {
  traffic: { set: "mci", name: "car-multiple" },
  police: { set: "mci", name: "police-badge" },
  accident: { set: "mci", name: "car-emergency" },
  hazard: { set: "mci", name: "alert" },
  checkpoint: { set: "mci", name: "boom-gate" },
  closure: { set: "mci", name: "minus-circle" },
};
const REPORT_LABELS: Record<ReportKind, string> = {
  traffic: "Traffic report",
  police: "Police report",
  accident: "Accident report",
  hazard: "Hazard report",
  checkpoint: "Checkpoint report",
  closure: "Closure report",
};

interface LabPin {
  id: string;
  kind: ReportKind;
  coordinate: LatLng;
  size: MapPinSize;
  count?: number;
  faded: boolean;
  mine: boolean;
}

/** Small deterministic generator (same pins on every run and platform). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const PINS: LabPin[] = (() => {
  const random = seeded(20261205);
  return Array.from({ length: 50 }, (_, index): LabPin => {
    const distance = 150 + random() * 1650;
    const bearing = random() * 360;
    return {
      id: `report-${index}`,
      kind: REPORT_KINDS[index % REPORT_KINDS.length],
      coordinate: destinationPoint(LAB_CENTER, distance, bearing),
      size: index % 10 === 0 ? "lg" : index % 3 === 0 ? "sm" : "md",
      // One count above 99 shows the capped badge.
      count: index === 16 ? 140 : index % 8 === 0 ? 2 + (index % 7) : undefined,
      faded: index % 9 === 4,
      mine: index === 7 || index === 30,
    };
  });
})();

const ACCIDENT_PIN =
  PINS.find((pin) => pin.kind === "accident" && !pin.faded) ?? PINS[2];

const CARS: {
  id: string;
  kind: CarGlyphKind;
  coordinate: LatLng;
  heading: number;
}[] = [
  {
    id: "car-1",
    kind: "taxi",
    coordinate: destinationPoint(LAB_CENTER, 520, 25),
    heading: 155,
  },
  {
    id: "car-2",
    kind: "taxi",
    coordinate: destinationPoint(LAB_CENTER, 940, 205),
    heading: 290,
  },
  {
    id: "car-3",
    kind: "taxi",
    coordinate: destinationPoint(LAB_CENTER, 1250, 118),
    heading: 64,
  },
  {
    id: "car-4",
    kind: "driver",
    coordinate: destinationPoint(LAB_CENTER, 700, 300),
    heading: 210,
  },
  {
    id: "car-5",
    kind: "driver",
    coordinate: destinationPoint(LAB_CENTER, 1380, 345),
    heading: 12,
  },
];

/** One simulated GPS fix per second at ~50 km/h. */
const DRIVE_TICK_MS = 1000;
const DRIVE_STEP_M = 14;
const DRIVE_START_M = 420;
/** Standing still, the puck is the default one with a typical in-town GPS accuracy (halo shows when zoomed in). */
const STANDING_ACCURACY_M = 40;

// ---------------------------------------------------------------------------------------------------------

/** React Native Web reads `dir` on a View (CSS mirrors its rows); native ignores it (the app uses I18nManager). */
const DirView = View as unknown as ComponentType<
  ViewProps & { dir?: "ltr" | "rtl" }
>;

function headingAlong(route: readonly LatLng[], distanceM: number): number {
  return bearingDeg(
    pointAlong(route, distanceM),
    pointAlong(route, distanceM + 12),
  );
}

function asLanguage(
  value: string | string[] | undefined,
): LanguageCode | undefined {
  const code = Array.isArray(value) ? value[0] : value;
  return SUPPORTED_LANGUAGES.find((language) => language === code);
}

function asScheme(
  value: string | string[] | undefined,
): ColorScheme | undefined {
  const scheme = Array.isArray(value) ? value[0] : value;
  return scheme === "light" || scheme === "dark" ? scheme : undefined;
}

export default function MapLabRoute() {
  if (!IS_DEMO) return <Redirect href="/" />;
  return <MapLab />;
}

function MapLab() {
  const params = useLocalSearchParams<{ lang?: string; theme?: string }>();
  const { i18n } = useTranslation();
  const requestedLanguage = asLanguage(params.lang);
  const language = requestedLanguage ?? asLanguage(i18n.language) ?? "en";
  const systemScheme = useColorScheme();
  const [schemeOverride, setSchemeOverride] = useState<ColorScheme | null>(
    null,
  );
  const scheme: ColorScheme =
    schemeOverride ??
    asScheme(params.theme) ??
    (systemScheme === "dark" ? "dark" : "light");
  const colors = palette[scheme];
  const digits = useSettingsStore((s) => s.digits);
  const format = getFormat(language, digits);
  const insets = useSafeAreaInsets();
  const mapRef = useRef<AppMapHandle>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [useAlternative, setUseAlternative] = useState(false);
  const [dropped, setDropped] = useState<LatLng | null>(null);
  /** Long presses the map reported: one per press (shown once there is one, to check that). */
  const [longPresses, setLongPresses] = useState(0);
  const [camera, setCamera] = useState<CameraState>(INITIAL_CAMERA);
  const [atDestination, setAtDestination] = useState(false);
  const [driving, setDriving] = useState(false);
  const [following, setFollowing] = useState(false);
  const [driveM, setDriveM] = useState(DRIVE_START_M);

  // The lab follows `?lang=` itself (the app's root layout does this for real screens).
  useEffect(() => {
    if (requestedLanguage && i18n.language !== requestedLanguage)
      void i18n.changeLanguage(requestedLanguage);
  }, [i18n, requestedLanguage]);

  useEffect(() => {
    if (!driving) return;
    const timer = setInterval(
      () => setDriveM((m) => (m + DRIVE_STEP_M) % ROUTE_LENGTH_M),
      DRIVE_TICK_MS,
    );
    return () => clearInterval(timer);
  }, [driving]);

  const activeRoute = useAlternative ? ALTERNATIVE : ROUTE;
  const puckPosition = pointAlong(activeRoute, driveM);
  const puckHeading = headingAlong(activeRoute, driveM);

  // Follow the puck: one camera move per simulated fix, as long as the user does not pan the map.
  useEffect(() => {
    if (!driving || !following) return;
    const route = useAlternative ? ALTERNATIVE : ROUTE;
    mapRef.current?.animateCamera(
      {
        center: pointAlong(route, driveM),
        heading: headingAlong(route, driveM),
        zoom: 16.5,
        pitch: 50,
      },
      { durationMs: DRIVE_TICK_MS },
    );
  }, [driving, following, driveM, useAlternative]);

  const markers: MapMarker[] = [
    ...PINS.map((pin): MapMarker => {
      const selected = pin.id === selectedId;
      return {
        id: pin.id,
        coordinate: pin.coordinate,
        anchor: MAP_PIN_ANCHOR,
        // Selection, the touch size and the badge digits change the pin: native maps redraw it on a new version.
        version: `${selected ? 1 : 0}|${driving ? 1 : 0}|${format.language}|${format.arabicDigits ? 1 : 0}`,
        zIndex: selected ? 30 : pin.faded ? 10 : 20,
        accessibilityLabel: REPORT_LABELS[pin.kind],
        onPress: () => setSelectedId(selected ? null : pin.id),
        render: () => (
          <MapPin
            icon={REPORT_ICONS[pin.kind]}
            color={reportColors[pin.kind]}
            iconColor={onReportColors[pin.kind]}
            size={pin.size}
            selected={selected}
            faded={pin.faded}
            mine={pin.mine}
            badge={pin.count}
            minTouchSize={driving ? layout.navTouch : layout.minTouch}
          />
        ),
      };
    }),
    ...CARS.map(
      (car): MapMarker => ({
        id: car.id,
        coordinate: car.coordinate,
        anchor: CAR_GLYPH_ANCHOR,
        rotation: car.heading,
        flat: true,
        zIndex: 15,
        accessibilityLabel: car.kind === "taxi" ? "Taxi" : "Driver",
        render: () => <CarGlyph kind={car.kind} />,
      }),
    ),
    {
      id: "start",
      coordinate: START,
      anchor: MAP_PIN_ANCHOR,
      zIndex: 40,
      accessibilityLabel: "Start",
      render: () => (
        <MapPin
          icon={{ name: "navigate" }}
          color={palette.light.primary}
          size="lg"
        />
      ),
    },
    {
      id: "destination",
      coordinate: DESTINATION,
      anchor: MAP_PIN_ANCHOR,
      zIndex: 40,
      accessibilityLabel: "Destination",
      render: () => (
        <MapPin
          icon={{ name: "flag" }}
          color={palette.light.accent}
          iconColor={palette.light.onAccent}
          size="lg"
        />
      ),
    },
    ...(dropped
      ? [
          {
            id: "dropped",
            coordinate: dropped,
            anchor: MAP_PIN_ANCHOR,
            zIndex: 50,
            // Its colours follow the theme, so the theme is part of the version (native re-captures the bitmap).
            version: `${dropped.latitude},${dropped.longitude}|${scheme}`,
            accessibilityLabel: "Dropped pin",
            onPress: () => setDropped(null),
            render: () => (
              <MapPin
                icon={{ name: "pin" }}
                color={colors.text}
                iconColor={colors.bg}
                size="md"
              />
            ),
          } satisfies MapMarker,
        ]
      : []),
  ];

  const polylines: MapPolyline[] = [
    {
      id: "alternative",
      coordinates: useAlternative ? ROUTE : ALTERNATIVE,
      color: colors.routeAlternative,
      width: 6,
      outlineColor: colors.routeCasing,
      outlineWidth: 2,
      zIndex: 1,
      onPress: () => setUseAlternative((value) => !value),
    },
    {
      id: "route",
      coordinates: activeRoute,
      color: colors.primary,
      width: 7,
      outlineColor: colors.routeCasing,
      outlineWidth: 2,
      zIndex: 2,
    },
  ];

  const circles: MapCircle[] = [
    {
      id: "pickup-area",
      center: DESTINATION,
      radiusM: 600,
      fillColor: withAlpha(colors.primary, 0.1),
      strokeColor: withAlpha(colors.primary, 0.55),
      strokeWidth: 1.5,
    },
    {
      id: "accident-area",
      center: ACCIDENT_PIN.coordinate,
      radiusM: 250,
      fillColor: withAlpha(reportColors.accident, 0.14),
      strokeColor: withAlpha(reportColors.accident, 0.6),
      strokeWidth: 1.5,
    },
  ];

  // Tilted or rotated, as the map reports it (the user can also tilt or rotate it by hand).
  const heading = camera.heading ?? 0;
  const tilted =
    (camera.pitch ?? 0) > FLAT_TOLERANCE_DEG ||
    Math.min(heading, 360 - heading) > FLAT_TOLERANCE_DEG;

  // Explicit camera commands end "follow the puck", like a user gesture does.
  const fit = () => {
    setFollowing(false);
    mapRef.current?.fitToCoordinates(activeRoute, {
      padding: {
        top: spacing.xl,
        right: spacing.xl,
        bottom: spacing.xl,
        left: spacing.xl,
      },
    });
  };
  const animate = () => {
    const next = !atDestination;
    setFollowing(false);
    setAtDestination(next);
    mapRef.current?.animateCamera(
      next
        ? { center: DESTINATION, zoom: 16.5 }
        : { center: LAB_CENTER, zoom: INITIAL_CAMERA.zoom },
      { durationMs: 1200 },
    );
  };
  const tilt = () => {
    setFollowing(false);
    mapRef.current?.animateCamera(
      tilted ? { pitch: 0, heading: 0 } : { pitch: 55, heading: 35 },
      { durationMs: 600 },
    );
  };
  const drive = () => {
    setDriving((value) => !value);
    setFollowing(!driving);
  };

  const panel = [
    styles.panel,
    { backgroundColor: colors.surface, borderColor: colors.border },
    scheme === "light" ? styles.panelShadow : styles.panelBorder,
  ];
  // Separate texts, so Arabic-Indic digits next to Latin letters and degree signs cannot reorder each other.
  const readout = [
    {
      key: "zoom",
      text: `zoom ${format.number(camera.zoom, { maximumFractionDigits: 1 })}`,
    },
    {
      key: "heading",
      text: `heading ${format.number(Math.round(camera.heading ?? 0))}°`,
    },
    {
      key: "pitch",
      text: `pitch ${format.number(Math.round(camera.pitch ?? 0))}°`,
    },
    ...(longPresses > 0
      ? [
          {
            key: "long-presses",
            text: `long presses ${format.number(longPresses)}`,
          },
        ]
      : []),
  ];

  return (
    <DirView
      dir={RTL_LANGUAGES.includes(language) ? "rtl" : "ltr"}
      style={[styles.root, { backgroundColor: colors.bg }]}
    >
      <AppMap
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        testID="map-lab"
        initialCamera={INITIAL_CAMERA}
        markers={markers}
        polylines={polylines}
        circles={circles}
        userLocation={
          driving
            ? {
                coordinate: puckPosition,
                heading: puckHeading,
                mode: "navigating",
              }
            : {
                coordinate: puckPosition,
                heading: puckHeading,
                accuracyM: STANDING_ACCURACY_M,
              }
        }
        colorScheme={scheme}
        mapPadding={{
          top: insets.top + PANEL_TOP,
          bottom: insets.bottom + PANEL_BOTTOM,
        }}
        onPress={() => setSelectedId(null)}
        onLongPress={(coordinate) => {
          setDropped(coordinate);
          setLongPresses((count) => count + 1);
        }}
        onUserGesture={() => setFollowing(false)}
        onCameraIdle={setCamera}
      />

      <View style={[panel, styles.top, { marginTop: insets.top + spacing.sm }]}>
        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: colors.text }]}>Map lab</Text>
          <View style={styles.readout} testID="map-lab-camera">
            {readout.map((part) => (
              <Text
                key={part.key}
                style={[styles.caption, { color: colors.textSecondary }]}
              >
                {part.text}
              </Text>
            ))}
          </View>
        </View>
        <LabButton
          icon={scheme === "dark" ? "sunny-outline" : "moon-outline"}
          label={scheme === "dark" ? "Light map" : "Dark map"}
          iconOnly
          scheme={scheme}
          onPress={() =>
            setSchemeOverride(scheme === "dark" ? "light" : "dark")
          }
        />
      </View>

      <View
        style={[
          panel,
          styles.bottom,
          { marginBottom: insets.bottom + spacing.sm },
        ]}
      >
        <LabButton
          icon="scan-outline"
          label="Fit"
          scheme={scheme}
          onPress={fit}
        />
        <LabButton
          icon="paper-plane-outline"
          label="Animate"
          scheme={scheme}
          active={atDestination}
          onPress={animate}
        />
        <LabButton
          icon="cube-outline"
          label="Tilt"
          scheme={scheme}
          active={tilted}
          onPress={tilt}
        />
        <LabButton
          icon={driving ? "stop-circle-outline" : "car-sport-outline"}
          label={driving ? "Stop" : "Drive"}
          scheme={scheme}
          active={driving}
          onPress={drive}
        />
      </View>

      {/* A gesture (or a camera button) ended "follow the puck" while driving: offer to resume it. */}
      {driving && !following ? (
        <View
          style={[
            styles.recenterRow,
            {
              bottom:
                insets.bottom + spacing.sm + BOTTOM_PANEL_HEIGHT + spacing.sm,
            },
          ]}
        >
          <Pressable
            onPress={() => setFollowing(true)}
            accessibilityRole="button"
            accessibilityLabel="Recenter"
            testID="map-lab-recenter"
            style={({ pressed }) => [
              styles.recenter,
              { backgroundColor: colors.primary },
              scheme === "light" ? styles.panelShadow : null,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="navigate" size={18} color={colors.onPrimary} />
            <Text
              style={[styles.recenterLabel, { color: colors.onPrimary }]}
              numberOfLines={1}
            >
              Recenter
            </Text>
          </Pressable>
        </View>
      ) : null}
    </DirView>
  );
}

interface LabButtonProps {
  icon: ComponentProps<typeof Ionicons>["name"];
  label: string;
  scheme: ColorScheme;
  onPress: () => void;
  /** On/off state of a toggle button; leave it out for a plain button. */
  active?: boolean;
  iconOnly?: boolean;
}

/**
 * Toggle state for assistive tech: `aria-pressed` on web (react-native-web drops `accessibilityState`, and
 * React Native's types do not list `aria-pressed`), the selected state on iOS and Android.
 */
function toggleState(active: boolean | undefined): object {
  if (active === undefined) return {};
  return Platform.OS === "web"
    ? { "aria-pressed": active }
    : { "aria-selected": active };
}

function LabButton({
  icon,
  label,
  scheme,
  onPress,
  active,
  iconOnly = false,
}: LabButtonProps) {
  const colors = palette[scheme];
  const on = active === true;
  const foreground = on ? colors.primary : colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...toggleState(active)}
      style={({ pressed }) => [
        iconOnly ? styles.iconButton : styles.button,
        { backgroundColor: on ? colors.primarySoft : colors.surfaceAlt },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={20} color={foreground} />
      {iconOnly ? null : (
        <Text
          style={[styles.buttonLabel, { color: foreground }]}
          numberOfLines={1}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  panel: {
    position: "absolute",
    start: spacing.sm,
    end: spacing.sm,
    borderRadius: radius.lg,
    padding: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  panelShadow: {
    boxShadow: shadows.floating,
  },
  panelBorder: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  top: {
    top: 0,
  },
  bottom: {
    bottom: 0,
  },
  titleBlock: {
    flex: 1,
    // English dev labels: keep them at the start edge in RTL too (their own text direction is LTR).
    alignItems: "flex-start",
    paddingHorizontal: spacing.xxs,
  },
  readout: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.sm,
  },
  title: {
    fontSize: typeScale.bodyStrong.size,
    lineHeight: typeScale.bodyStrong.lineHeight,
    fontWeight: typeScale.bodyStrong.weight,
  },
  caption: {
    fontSize: typeScale.caption.size,
    lineHeight: typeScale.caption.lineHeight,
    fontWeight: typeScale.caption.weight,
    fontVariant: ["tabular-nums"],
  },
  button: {
    flex: 1,
    minHeight: layout.minTouch,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs / 2,
    paddingVertical: spacing.xxs,
  },
  iconButton: {
    width: layout.minTouch,
    height: layout.minTouch,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonLabel: {
    fontSize: typeScale.micro.size,
    lineHeight: typeScale.micro.lineHeight,
    fontWeight: typeScale.micro.weight,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  recenterRow: {
    position: "absolute",
    start: 0,
    end: 0,
    alignItems: "center",
    pointerEvents: "box-none",
  },
  recenter: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: layout.minTouch,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
  },
  recenterLabel: {
    fontSize: typeScale.callout.size,
    lineHeight: typeScale.callout.lineHeight,
    fontWeight: typeScale.bodyStrong.weight,
  },
});
