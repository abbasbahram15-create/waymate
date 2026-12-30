/**
 * <AppMap> on iOS and Android, built on react-native-maps.
 *   - Android: Google Maps with the Axiaway style (google-styles.ts).
 *   - iOS: Google Maps when the build has a Google key (`extra.hasGoogleMapsIosKey`), otherwise Apple Maps
 *     (muted standard map, zoom ↔ camera altitude conversion, see zoom.ts; the camera centre is kept in the
 *     area left by `mapPadding`, see `Centring`).
 * The app draws its own user puck. Marker content is cached as a bitmap by Google Maps, so it is only
 * re-captured right after its `version` changes.
 *
 * Verified by typecheck only in this repo (no device/simulator in CI): see docs/PROGRESS.md.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Constants from 'expo-constants';
import { useFonts } from 'expo-font';
import { Fragment, memo, useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import type MapViewInstance from 'react-native-maps';
import { useReducedMotion } from 'react-native-reanimated';
import type {
  Camera,
  Details,
  LongPressEvent,
  MapPolylineProps,
  MapPressEvent,
  MapMarker as NativeMarkerInstance,
  Region,
} from 'react-native-maps';

import type { LatLng } from '@/services/types';
import { palette, type ColorScheme } from '@/theme/tokens';
import { logger } from '@/utils/logger';

import { ZERO_OFFSET, centerShowingAt, coordinateAtOffset, paddedCenterOffset, type CameraPose, type ScreenOffset } from './camera-offset';
import { withAlpha } from './colors';
import { boundsOf, haversineM } from './geometry';
import { googleMapStyles } from './google-styles';
import {
  DEFAULT_CAMERA_ANIMATION_MS,
  DEFAULT_MARKER_ANCHOR,
  DEFAULT_OUTLINE_WIDTH,
  MIN_ACCURACY_HALO_M,
  MarkerContent,
  PUCK_GLIDE_MS,
  PUCK_JUMP_M,
  PUCK_Z_INDEX,
  SINGLE_POINT_ZOOM,
  addInsets,
  fullInsets,
  overlayDrawOrder,
  overlayKey,
  sameCoordinate,
} from './shared';
import type {
  AppMapHandle,
  AppMapProps,
  CameraState,
  CameraTarget,
  EdgeInsets,
  MapMarker as AppMapMarker,
  MapPolyline,
  UserLocationPuck,
} from './types';
import { UserPuck } from './user-puck';
import { MAX_ZOOM, altitudeForZoom, centerForBounds, zoomForAltitude, zoomForBounds } from './zoom';

type MapsModule = typeof import('react-native-maps');

/**
 * react-native-maps needs its native module. It is required lazily so that Jest (and any runtime without
 * the module) gets a plain placeholder instead of a crash when a screen renders a map.
 */
function loadMaps(): MapsModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional native module, see above
    return require('react-native-maps') as MapsModule;
  } catch {
    return null;
  }
}

const Maps = loadMaps();
const USES_GOOGLE = Platform.OS === 'android' || (Platform.OS === 'ios' && Constants.expoConfig?.extra?.hasGoogleMapsIosKey === true);

/** How long a marker keeps `tracksViewChanges` on after a content change (SVG + icon font settle). */
const TRACK_VIEW_CHANGES_MS = 700;
/** Google Maps' native `fitToCoordinates` animation takes about this long. */
const FIT_ANIMATION_MS = 1000;
/** Region events can trail the end of an animation a little. */
const PROGRAMMATIC_GRACE_MS = 300;
/**
 * Apple Maps reports a tap on a tappable line twice: to the line, then to the map as a plain tap. A map tap
 * this soon after a line tap is that same tap.
 */
const OVERLAY_PRESS_GRACE_MS = 300;

type PolylinePressEvent = Parameters<NonNullable<MapPolylineProps['onPress']>>[0];

/**
 * Where the native map shows its camera centre: in the middle of the view, or of the area inside
 * `mapPadding`. Google Maps does the latter. Apple Maps turns `mapPadding` into the view's layout margins,
 * and MapKit does not document whether its camera centres inside them: <AppMap> measures it once on the
 * first camera that can tell the two apart (`measureCentring`), and until then assumes the whole view.
 * Either way the camera centre of <AppMap> shows in the middle of the area left by `mapPadding`.
 */
type Centring = 'view' | 'padding';
const ASSUMED_APPLE_CENTRING: Centring = 'view';
/** The two centrings can be told apart once the padded middle is this far (pt) from the view's middle. */
const CENTRING_PROBE_MIN_PT = 8;

function isCoordinate(value: unknown): value is LatLng {
  if (typeof value !== 'object' || value === null) return false;
  const { latitude, longitude } = value as Partial<LatLng>;
  return typeof latitude === 'number' && typeof longitude === 'number';
}

interface Size {
  width: number;
  height: number;
}

function offsetLength(offset: ScreenOffset): number {
  return Math.hypot(offset.x, offset.y);
}

/**
 * Where, from the middle of the view, the native camera centre must sit so that our camera centre shows in
 * the middle of the area left by `mapPadding` (`paddedOffset`).
 */
function nativeCenterOffset(centring: Centring, paddedOffset: ScreenOffset): ScreenOffset {
  return !USES_GOOGLE && centring === 'view' ? paddedOffset : ZERO_OFFSET;
}

/**
 * Our camera (Google zoom scale, see zoom.ts) in the units of the native map SDK. On Apple Maps, the native
 * centre is moved so that our centre shows `offset` points from the middle of the view.
 */
function toNativeCamera(camera: CameraState, viewportHeight: number, offset: ScreenOffset): Camera {
  const heading = camera.heading ?? 0;
  const pitch = camera.pitch ?? 0;
  if (USES_GOOGLE) return { center: camera.center, zoom: camera.zoom, heading, pitch };
  // MapKit wants the camera altitude; the zoom.ts distance is measured along the (tilted) view ray.
  const distance = altitudeForZoom(camera.zoom, camera.center.latitude, viewportHeight);
  const center = offsetLength(offset) > 0 ? centerShowingAt(camera.center, offset, { zoom: camera.zoom, heading, pitch }, viewportHeight) : camera.center;
  return { center, heading, pitch, altitude: distance * Math.cos((pitch * Math.PI) / 180) };
}

/** What the outer <AppMap> asks of the mounted native map. */
interface NativeMapApi {
  animateCamera(target: CameraTarget, durationMs: number | undefined): void;
  fitToCoordinates(coordinates: LatLng[], options: { padding?: Partial<EdgeInsets>; animated?: boolean; maxZoom?: number }): void;
  getCamera(): Promise<CameraState>;
}

type Command = (api: NativeMapApi) => void;

export function AppMap({ ref, style, testID, ...props }: AppMapProps & { ref?: Ref<AppMapHandle> }) {
  const [size, setSize] = useState<Size | null>(null);
  const apiRef = useRef<NativeMapApi | null>(null);
  const readyRef = useRef(false);
  /** Camera commands sent before the map is ready; only the last one matters. */
  const pendingRef = useRef<Command | null>(null);

  const run = (command: Command) => {
    const api = apiRef.current;
    if (api && readyRef.current) command(api);
    else pendingRef.current = command;
  };

  useImperativeHandle(ref, () => ({
    animateCamera: (target, options) => run((api) => api.animateCamera(target, options?.durationMs)),
    fitToCoordinates: (coordinates, options) => run((api) => api.fitToCoordinates(coordinates, options ?? {})),
    getCamera: () => (apiRef.current && readyRef.current ? apiRef.current.getCamera() : Promise.resolve(props.initialCamera)),
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((previous) => (previous && previous.width === width && previous.height === height ? previous : { width, height }));
  };

  const handleMapReady = () => {
    readyRef.current = true;
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending && apiRef.current) pending(apiRef.current);
    props.onReady?.();
  };

  return (
    <View style={[styles.root, { backgroundColor: palette[props.colorScheme].bg }, style]} onLayout={handleLayout} testID={testID}>
      {Maps && size && size.width > 0 && size.height > 0 ? (
        <NativeMapView {...props} maps={Maps} size={size} ref={apiRef} onMapReady={handleMapReady} />
      ) : null}
    </View>
  );
}

interface NativeMapViewProps extends Omit<AppMapProps, 'style' | 'testID' | 'onReady'> {
  maps: MapsModule;
  size: Size;
  ref: Ref<NativeMapApi>;
  onMapReady: () => void;
}

function NativeMapView({
  maps,
  size,
  ref,
  onMapReady,
  initialCamera,
  markers = [],
  polylines = [],
  circles = [],
  userLocation,
  showsTraffic = false,
  colorScheme,
  mapPadding,
  rotateEnabled = true,
  pitchEnabled = true,
  scrollEnabled = true,
  zoomEnabled = true,
  onPress,
  onLongPress,
  onUserGesture,
  onCameraIdle,
}: NativeMapViewProps) {
  const MapView = maps.default;
  const { Circle } = maps;
  const mapRef = useRef<MapViewInstance>(null);
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({ ...Ionicons.font, ...MaterialCommunityIcons.font });
  const fontsReady = fontsLoaded || fontError != null;
  /** Apple Maps cannot rotate markers with the map: their content is counter-rotated by the camera heading. */
  const [appleHeading, setAppleHeading] = useState(initialCamera.heading ?? 0);
  const cameraRef = useRef<CameraState>(initialCamera);
  /** Until this time (ms) camera moves are ours, not the user's (Apple Maps has no `isGesture`). */
  const programmaticUntilRef = useRef(0);
  const gestureRef = useRef(false);
  /** When (ms) a tappable line was last pressed (see OVERLAY_PRESS_GRACE_MS). */
  const overlayPressAtRef = useRef(Number.NEGATIVE_INFINITY);
  const markersRef = useRef(markers);
  const padding = fullInsets(mapPadding);
  /** Our camera centre belongs in the middle of the area left by `mapPadding`: this far from the view's middle. */
  const paddedOffset = paddedCenterOffset(padding);
  const paddedOffsetKey = `${paddedOffset.x}:${paddedOffset.y}`;
  // The native map applies its initial camera once; freeze it so a resize does not re-send it.
  const [initialOffset] = useState(() => nativeCenterOffset(ASSUMED_APPLE_CENTRING, paddedOffset));
  const [nativeInitialCamera] = useState(() => toNativeCamera(initialCamera, size.height, initialOffset));
  /** Apple Maps: how MapKit centres its camera, once measured (see `Centring`). */
  const centringRef = useRef<Centring | null>(null);
  /** What the camera on screen was sent for: the padding's middle and the native centre offset used. */
  const sentRef = useRef({ paddedOffsetKey, offset: initialOffset });
  const mapHeading = USES_GOOGLE ? 0 : appleHeading;

  useEffect(() => {
    markersRef.current = markers;
  });

  const markProgrammatic = (durationMs: number) => {
    programmaticUntilRef.current = Date.now() + durationMs + PROGRAMMATIC_GRACE_MS;
  };

  const currentNativeOffset = () => nativeCenterOffset(centringRef.current ?? ASSUMED_APPLE_CENTRING, paddedOffset);

  const needsCentringProbe = () => !USES_GOOGLE && centringRef.current === null && offsetLength(paddedOffset) >= CENTRING_PROBE_MIN_PT;

  /** Apple Maps: finds where MapKit shows its camera centre, the middle of the view or of the padded area. */
  const measureCentring = async (): Promise<void> => {
    const map = mapRef.current;
    if (!map || !needsCentringProbe()) return;
    try {
      const camera = await map.getCamera();
      const point = await map.pointForCoordinate(camera.center);
      const fromView = Math.hypot(point.x - size.width / 2, point.y - size.height / 2);
      const fromPadded = Math.hypot(point.x - size.width / 2 - paddedOffset.x, point.y - size.height / 2 - paddedOffset.y);
      centringRef.current = fromView <= fromPadded ? 'view' : 'padding';
    } catch (error) {
      // Keep the assumption rather than measuring again on every camera stop.
      centringRef.current = ASSUMED_APPLE_CENTRING;
      logger.warn('AppMap: could not measure where Apple Maps centres its camera', error);
    }
  };

  /** Apple Maps: the coordinate in the middle of the area left by `mapPadding`, i.e. our camera centre. */
  const readAppleCenter = async (map: MapViewInstance, nativeCenter: LatLng, pose: CameraPose): Promise<LatLng> => {
    if (offsetLength(paddedOffset) === 0) return nativeCenter;
    try {
      const coordinate: unknown = await map.coordinateForPoint({ x: size.width / 2 + paddedOffset.x, y: size.height / 2 + paddedOffset.y });
      if (isCoordinate(coordinate)) return { latitude: coordinate.latitude, longitude: coordinate.longitude };
    } catch {
      // Fall back to the camera model.
    }
    return coordinateAtOffset(nativeCenter, currentNativeOffset(), pose, size.height);
  };

  const readCamera = async (): Promise<CameraState> => {
    const map = mapRef.current;
    if (!map) return cameraRef.current;
    try {
      const camera = await map.getCamera();
      const heading = camera.heading ?? 0;
      const pitch = camera.pitch ?? 0;
      const nativeCenter = { latitude: camera.center.latitude, longitude: camera.center.longitude };
      let state: CameraState;
      if (USES_GOOGLE) {
        state = { center: nativeCenter, zoom: typeof camera.zoom === 'number' ? camera.zoom : cameraRef.current.zoom, heading, pitch };
      } else {
        // MapKit reports the altitude; the zoom.ts distance is measured along the (tilted) view ray.
        const distance = typeof camera.altitude === 'number' ? camera.altitude / Math.max(0.2, Math.cos((pitch * Math.PI) / 180)) : null;
        const nativeZoom = distance === null ? cameraRef.current.zoom : zoomForAltitude(distance, nativeCenter.latitude, size.height);
        const center = await readAppleCenter(map, nativeCenter, { zoom: nativeZoom, heading, pitch });
        // Same latitude as `toNativeCamera` uses for the altitude: our centre's.
        const zoom = distance === null ? nativeZoom : zoomForAltitude(distance, center.latitude, size.height);
        state = { center, zoom, heading, pitch };
      }
      cameraRef.current = state;
      return state;
    } catch {
      return cameraRef.current;
    }
  };

  const moveCamera = (camera: CameraState, durationMs: number | undefined) => {
    const map = mapRef.current;
    if (!map) return;
    const duration = durationMs ?? DEFAULT_CAMERA_ANIMATION_MS;
    markProgrammatic(duration);
    cameraRef.current = camera;
    if (!USES_GOOGLE) setAppleHeading(camera.heading ?? 0);
    const offset = currentNativeOffset();
    sentRef.current = { paddedOffsetKey, offset };
    const nativeCamera = toNativeCamera(camera, size.height, offset);
    // react-native-maps turns a 0 ms animation into 500 ms; jump instead. On Apple Maps it ignores `duration`
    // (MapKit animates with its own timing): follow mode there is on the device checklist (docs/PROGRESS.md).
    if (duration <= 0) map.setCamera(nativeCamera);
    else map.animateCamera(nativeCamera, { duration });
  };

  /**
   * Apple Maps: sends the camera again when it no longer shows its centre in the middle of the area left by
   * `mapPadding`: the padding changed (Google Maps and the web map follow it by themselves), or MapKit turned
   * out to centre differently than assumed.
   */
  const realignCamera = () => {
    if (USES_GOOGLE || !mapRef.current) return;
    const sent = sentRef.current;
    const offset = currentNativeOffset();
    if (sent.paddedOffsetKey === paddedOffsetKey && sent.offset.x === offset.x && sent.offset.y === offset.y) return;
    moveCamera(cameraRef.current, 0);
  };

  const handlePaddingChange = useEffectEvent(realignCamera);
  useEffect(() => {
    if (ready) handlePaddingChange();
  }, [ready, paddedOffsetKey]);

  useImperativeHandle(ref, () => ({
    animateCamera(target, durationMs) {
      const current = cameraRef.current;
      moveCamera(
        {
          center: target.center ?? current.center,
          zoom: target.zoom ?? current.zoom,
          heading: target.heading ?? current.heading,
          pitch: target.pitch ?? current.pitch,
        },
        durationMs,
      );
    },
    fitToCoordinates(coordinates, { padding: extra, animated = true, maxZoom }) {
      const map = mapRef.current;
      if (!map || coordinates.length === 0) return;
      const bounds = boundsOf(coordinates);
      const fitZoom = zoomForBounds(bounds, size, addInsets(padding, extra));
      const cap = maxZoom ?? (coordinates.length === 1 ? SINGLE_POINT_ZOOM : MAX_ZOOM);
      if (USES_GOOGLE && coordinates.length > 1 && fitZoom <= cap) {
        markProgrammatic(animated ? FIT_ANIMATION_MS : 0);
        // Google adds `edgePadding` to `mapPadding`.
        map.fitToCoordinates(coordinates, { edgePadding: fullInsets(extra), animated });
        return;
      }
      // Same end state as a native bounds fit: north up, no tilt, the bounds in the middle of the area left by
      // both paddings. Apple Maps always fits this way, as its native fit does not know how MapKit treats
      // `mapPadding` (see `Centring`).
      const zoom = Math.min(fitZoom, cap);
      const center = centerForBounds(bounds, zoom, paddedCenterOffset(fullInsets(extra)));
      moveCamera({ center, zoom, heading: 0, pitch: 0 }, animated ? undefined : 0);
    },
    getCamera: readCamera,
  }));

  const emitUserGesture = () => {
    if (gestureRef.current) return;
    gestureRef.current = true;
    onUserGesture?.();
  };

  const handleMapReady = () => {
    // The map settles its first camera right after loading: that is not the user either.
    markProgrammatic(DEFAULT_CAMERA_ANIMATION_MS);
    const finish = () => {
      setReady(true);
      onMapReady();
    };
    // Camera commands wait until Apple Maps' centring is known, so that they land in the right place.
    if (needsCentringProbe()) void measureCentring().then(finish);
    else finish();
  };

  const handleRegionChange = (_region: Region, details: Details) => {
    if (details?.isGesture) emitUserGesture();
    // Apple Maps does not report `isGesture`: any camera move we did not start is the user's.
    else if (!USES_GOOGLE && ready && Date.now() > programmaticUntilRef.current) emitUserGesture();
  };

  const handleRegionChangeComplete = () => {
    gestureRef.current = false;
    void readCamera().then(async (camera) => {
      if (!USES_GOOGLE) setAppleHeading(camera.heading ?? 0);
      onCameraIdle?.(camera);
      // The padding was even when the map loaded: measure Apple Maps' centring now that it is not.
      if (needsCentringProbe()) {
        await measureCentring();
        realignCamera();
      }
    });
  };

  const handlePress = (event: MapPressEvent) => {
    const action: string | undefined = event.nativeEvent.action;
    const coordinate: unknown = event.nativeEvent.coordinate;
    // Only plain map taps. Markers and lines report their own taps here too (`marker-press`,
    // `polyline-press`, or a line event bubbling up without a coordinate on iOS Google Maps).
    if ((action !== undefined && action !== 'press') || !isCoordinate(coordinate)) return;
    if (Date.now() - overlayPressAtRef.current < OVERLAY_PRESS_GRACE_MS) return;
    onPress?.({ latitude: coordinate.latitude, longitude: coordinate.longitude });
  };

  const handleLinePress = (line: MapPolyline) => {
    overlayPressAtRef.current = Date.now();
    line.onPress?.();
  };

  const handleLongPress = (event: LongPressEvent) => {
    onLongPress?.(event.nativeEvent.coordinate);
  };

  const handleMarkerPress = (id: string) => {
    markersRef.current.find((marker) => marker.id === id)?.onPress?.();
  };

  const overlays = overlayDrawOrder(circles, polylines);
  // Apple Maps draws overlays in insertion order (no zIndex): remount them all when the order changes.
  const overlayOrderKey = USES_GOOGLE ? 'z' : overlays.map(overlayKey).join(',');

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      provider={USES_GOOGLE ? maps.PROVIDER_GOOGLE : undefined}
      initialCamera={nativeInitialCamera}
      customMapStyle={USES_GOOGLE ? googleMapStyles[colorScheme] : undefined}
      userInterfaceStyle={colorScheme}
      mapType={USES_GOOGLE ? 'standard' : 'mutedStandard'}
      loadingBackgroundColor={palette[colorScheme].bg}
      mapPadding={padding}
      paddingAdjustmentBehavior="never"
      showsUserLocation={false}
      showsMyLocationButton={false}
      showsCompass={false}
      showsScale={false}
      showsIndoors={false}
      showsIndoorLevelPicker={false}
      showsTraffic={showsTraffic}
      toolbarEnabled={false}
      moveOnMarkerPress={false}
      rotateEnabled={rotateEnabled}
      pitchEnabled={pitchEnabled}
      scrollEnabled={scrollEnabled}
      zoomEnabled={zoomEnabled}
      onMapReady={handleMapReady}
      onPanDrag={emitUserGesture}
      onRegionChange={handleRegionChange}
      onRegionChangeComplete={handleRegionChangeComplete}
      onPress={handlePress}
      onLongPress={handleLongPress}
    >
      <Fragment key={overlayOrderKey}>
        {overlays.map((overlay) =>
          overlay.kind === 'circle' ? (
            <Circle
              key={overlayKey(overlay)}
              center={overlay.circle.center}
              radius={overlay.circle.radiusM}
              fillColor={overlay.circle.fillColor}
              strokeColor={overlay.circle.strokeColor ?? 'transparent'}
              strokeWidth={overlay.circle.strokeColor ? (overlay.circle.strokeWidth ?? 1) : 0}
              zIndex={(overlay.circle.zIndex ?? 0) * 3}
            />
          ) : (
            <NativeLine key={overlayKey(overlay)} maps={maps} line={overlay.line} onLinePress={handleLinePress} />
          ),
        )}
        {/* Last, so that Apple Maps also draws it on top (Google: zIndex), and remounted with the others. */}
        {userLocation ? <AccuracyHalo maps={maps} puck={userLocation} colorScheme={colorScheme} /> : null}
      </Fragment>
      {markers.map((marker) => (
        <NativeMarker key={marker.id} maps={maps} marker={marker} fontsReady={fontsReady} mapHeading={mapHeading} onMarkerPress={handleMarkerPress} />
      ))}
      {userLocation ? <NativePuck maps={maps} puck={userLocation} colorScheme={colorScheme} fontsReady={fontsReady} mapHeading={mapHeading} /> : null}
    </MapView>
  );
}

interface NativeLineProps {
  maps: MapsModule;
  line: MapPolyline;
  onLinePress: (line: MapPolyline) => void;
}

/** One polyline of the contract: its casing (when it has one) drawn just under the line itself. */
function NativeLine({ maps, line, onLinePress }: NativeLineProps) {
  const { Polyline } = maps;
  const tappable = line.onPress !== undefined;
  const dash = line.dashed ? [Math.max(4, line.width * 2), Math.max(3, line.width * 1.5)] : undefined;

  const handlePress = (event: PolylinePressEvent) => {
    // The line's event also bubbles up to the map's `onPress`: the tap is the line's alone.
    event.stopPropagation();
    onLinePress(line);
  };
  // Apple Maps hit-tests every line that has a press handler: only tappable lines get one.
  const onPress = tappable ? handlePress : undefined;

  return (
    <>
      {line.outlineColor ? (
        <Polyline
          coordinates={line.coordinates}
          strokeColor={line.outlineColor}
          strokeWidth={line.width + 2 * (line.outlineWidth ?? DEFAULT_OUTLINE_WIDTH)}
          lineCap="round"
          lineJoin="round"
          zIndex={(line.zIndex ?? 0) * 3 + 1}
          tappable={tappable}
          onPress={onPress}
        />
      ) : null}
      <Polyline
        coordinates={line.coordinates}
        strokeColor={line.color}
        strokeWidth={line.width}
        lineCap="round"
        lineJoin="round"
        lineDashPattern={dash}
        zIndex={(line.zIndex ?? 0) * 3 + 2}
        tappable={tappable}
        onPress={onPress}
      />
    </>
  );
}

/**
 * Keeps `tracksViewChanges` on only for a moment after the content (identified by `key`) changed, so
 * Google Maps re-captures the marker bitmap then and stops re-drawing it on every frame.
 */
function useTracksViewChanges(key: string): boolean {
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const tracking = settledKey !== key;
  useEffect(() => {
    if (!tracking) return;
    const timer = setTimeout(() => setSettledKey(key), TRACK_VIEW_CHANGES_MS);
    return () => clearTimeout(timer);
  }, [tracking, key]);
  return tracking;
}

interface NativeMarkerProps {
  maps: MapsModule;
  marker: AppMapMarker;
  fontsReady: boolean;
  mapHeading: number;
  onMarkerPress: (id: string) => void;
}

function markerPropsEqual(previous: NativeMarkerProps, next: NativeMarkerProps): boolean {
  const a = previous.marker;
  const b = next.marker;
  return (
    a.id === b.id &&
    sameCoordinate(a.coordinate, b.coordinate) &&
    a.version === b.version &&
    a.zIndex === b.zIndex &&
    a.rotation === b.rotation &&
    a.flat === b.flat &&
    a.anchor?.x === b.anchor?.x &&
    a.anchor?.y === b.anchor?.y &&
    a.accessibilityLabel === b.accessibilityLabel &&
    (a.onPress === undefined) === (b.onPress === undefined) &&
    previous.fontsReady === next.fontsReady &&
    (a.rotation === undefined || previous.mapHeading === next.mapHeading)
  );
}

const NativeMarker = memo(function NativeMarker({ maps, marker, fontsReady, mapHeading, onMarkerPress }: NativeMarkerProps) {
  const { Marker } = maps;
  const anchor = marker.anchor ?? DEFAULT_MARKER_ANCHOR;
  const tracksViewChanges = useTracksViewChanges(`${String(marker.version ?? '')}|${fontsReady ? 1 : 0}`);
  const [contentSize, setContentSize] = useState<Size | null>(null);
  // Apple Maps has no `anchor`: shift the view so the anchor point lands on the coordinate.
  const centerOffset =
    !USES_GOOGLE && contentSize ? { x: (0.5 - anchor.x) * contentSize.width, y: (0.5 - anchor.y) * contentSize.height } : undefined;
  const appleRotation = !USES_GOOGLE && marker.rotation !== undefined ? marker.rotation - mapHeading : undefined;

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContentSize((previous) => (previous && previous.width === width && previous.height === height ? previous : { width, height }));
  };

  return (
    <Marker
      identifier={marker.id}
      coordinate={marker.coordinate}
      anchor={USES_GOOGLE ? anchor : undefined}
      centerOffset={centerOffset}
      zIndex={marker.zIndex}
      rotation={USES_GOOGLE ? marker.rotation : undefined}
      flat={USES_GOOGLE ? marker.flat === true || marker.rotation !== undefined : undefined}
      tracksViewChanges={tracksViewChanges}
      stopPropagation
      onPress={marker.onPress ? () => onMarkerPress(marker.id) : undefined}
      // react-native-maps 1.29 does not pass these to the native marker (Apple's annotation view, Google's
      // bitmap marker), so VoiceOver and TalkBack likely do not read them (device check in docs/PROGRESS.md).
      // A `title` would be read, but it opens a callout on tap. Web reads them (aria-label).
      accessibilityLabel={marker.accessibilityLabel}
      accessibilityRole={marker.onPress ? 'button' : undefined}
    >
      <View
        collapsable={false}
        style={[styles.markerContent, appleRotation !== undefined && { transform: [{ rotate: `${appleRotation}deg` }] }]}
        onLayout={USES_GOOGLE ? undefined : handleLayout}
      >
        <MarkerContent render={marker.render} version={marker.version} />
      </View>
    </Marker>
  );
}, markerPropsEqual);

interface AccuracyHaloProps {
  maps: MapsModule;
  puck: UserLocationPuck;
  colorScheme: ColorScheme;
}

/**
 * The GPS accuracy circle around the puck, when not navigating. It moves to each fix at once while the puck
 * glides there (a moving overlay would be re-added to Apple Maps on every frame), so it shows where the fix is.
 */
function AccuracyHalo({ maps, puck, colorScheme }: AccuracyHaloProps) {
  const { Circle } = maps;
  const accuracyM = puck.accuracyM;
  if ((puck.mode ?? 'default') !== 'default' || accuracyM === undefined || accuracyM < MIN_ACCURACY_HALO_M) return null;
  const primary = palette[colorScheme].primary;
  return (
    <Circle
      center={puck.coordinate}
      radius={accuracyM}
      fillColor={withAlpha(primary, 0.1)}
      strokeColor={withAlpha(primary, 0.28)}
      strokeWidth={1}
      zIndex={PUCK_Z_INDEX}
    />
  );
}

interface NativePuckProps {
  maps: MapsModule;
  puck: UserLocationPuck;
  colorScheme: ColorScheme;
  fontsReady: boolean;
  mapHeading: number;
}

/** The user's location: glides between fixes, lies flat on Google Maps, turns with the map when it has a heading. */
function NativePuck({ maps, puck, colorScheme, fontsReady, mapHeading }: NativePuckProps) {
  const { Marker } = maps;
  const markerRef = useRef<NativeMarkerInstance>(null);
  // The coordinate prop stays at the first fix: later fixes glide natively (animateMarkerToCoordinate).
  const [initialCoordinate] = useState(puck.coordinate);
  const lastCoordinateRef = useRef(puck.coordinate);
  const mode = puck.mode ?? 'default';
  const hasHeading = puck.heading !== undefined;
  const contentHeading = hasHeading ? (USES_GOOGLE ? 0 : (puck.heading ?? 0) - mapHeading) : undefined;
  const tracksViewChanges = useTracksViewChanges(`${mode}|${hasHeading ? 1 : 0}|${colorScheme}|${fontsReady ? 1 : 0}`);
  const reduceMotion = useReducedMotion();
  const { latitude, longitude } = puck.coordinate;

  useEffect(() => {
    const marker = markerRef.current;
    const next = { latitude, longitude };
    const previous = lastCoordinateRef.current;
    lastCoordinateRef.current = next;
    if (!marker || sameCoordinate(previous, next)) return;
    // Far jumps (first fix, a restarted demo drive) and Reduce Motion place the puck without gliding.
    if (reduceMotion || haversineM(previous, next) > PUCK_JUMP_M) marker.setCoordinates(next);
    else marker.animateMarkerToCoordinate(next, PUCK_GLIDE_MS);
  }, [latitude, longitude, reduceMotion]);

  return (
    <Marker
      ref={markerRef}
      identifier="wm-user-puck"
      coordinate={initialCoordinate}
      anchor={USES_GOOGLE ? DEFAULT_MARKER_ANCHOR : undefined}
      zIndex={PUCK_Z_INDEX}
      rotation={USES_GOOGLE && hasHeading ? puck.heading : undefined}
      // Flat in every mode, like the web puck: it lies on a tilted map, and a heading turns with the map
      // (a non-flat Google marker turns with the screen). Apple Maps cannot lay a marker flat.
      flat={USES_GOOGLE ? true : undefined}
      tracksViewChanges={tracksViewChanges}
      tappable={false}
    >
      <View collapsable={false} style={styles.markerContent}>
        <UserPuck mode={mode} heading={contentHeading} colorScheme={colorScheme} />
      </View>
    </Marker>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
  markerContent: {
    direction: 'ltr',
  },
});
