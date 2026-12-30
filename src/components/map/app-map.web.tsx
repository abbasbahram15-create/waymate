/**
 * <AppMap> on the web, built on maplibre-gl with OpenFreeMap vector tiles (OpenStreetMap data) recoloured
 * towards the Axiaway palette (web-style.ts). Same contract as the native map (types.ts):
 *   - markers are React Native views rendered through portals into maplibre markers (DOM), so they stay
 *     crisp, tappable and accessible; their content re-renders only when `version` changes;
 *   - polylines (with casing) and circles are GeoJSON layers drawn under the map labels, in zIndex order;
 *   - map labels follow the app language; the map itself is always left-to-right (never mirrored).
 * Zoom values are Google scale everywhere in the app; MapLibre's 512 px tiles are one level lower (zoom.ts).
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import type {
  ControlPosition,
  GeoJSONSource,
  JumpToOptions,
  LayerSpecification,
  Map as MapLibreMap,
  MapMouseEvent,
  MapTouchEvent,
  Marker as MapLibreMarker,
} from 'maplibre-gl';
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type ReactNode, type ReactPortal, type Ref } from 'react';
// react-dom has no type declarations here (@types/react-dom is not installed). The directive below is a
// ts-ignore on purpose, not a ts-expect-error: if the types ever arrive, this import still compiles and the
// directive can simply go.
// @ts-ignore -- see above
import { createPortal as untypedCreatePortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { RTL_LANGUAGES, SUPPORTED_LANGUAGES } from '@/config/app';
import type { LanguageCode, LatLng } from '@/services/types';
import { palette, type ColorScheme } from '@/theme/tokens';
import { logger } from '@/utils/logger';

import { withAlpha } from './colors';
import { boundsOf, circlePolygon, haversineM } from './geometry';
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
  fullInsets,
  normalizeHeading,
  overlayDrawOrder,
  sameCoordinate,
} from './shared';
import type {
  AppMapHandle,
  AppMapProps,
  CameraState,
  CameraTarget,
  EdgeInsets,
  MapCircle,
  MapMarker as AppMapMarker,
  MapPolyline,
  UserLocationPuck,
} from './types';
import { UserPuck } from './user-puck';
import { OVERLAY_PREFIX, OVERLAY_SLOT_ID, tuneWebMapStyle, webMapPalettes, webMapStyleUrl } from './web-style';
import { MAX_ZOOM, fromMapLibreZoom, toMapLibreZoom } from './zoom';

type MapLibre = typeof import('maplibre-gl');

/** react-dom's `createPortal`, typed here (see the import above); the real signature accepts more. */
const createPortal: (children: ReactNode, container: Element) => ReactPortal = untypedCreatePortal;

/** maplibre parses tiles in a module worker served from public/ (scripts/copy-maplibre-worker.mjs). */
const WORKER_URL = '/maplibre-gl-worker.mjs';
const MAX_PITCH = 60;
const FIT_ANIMATION_MS = 600;
/** Camera moves this long or longer are linear: they follow a moving puck tick by tick (no stop-and-go). */
const LINEAR_EASING_MIN_MS = 800;
/** A camera move that starts within this time of the previous one's end continues it (also linear). */
const CHAINED_MOVE_GAP_MS = 400;
/** Tap tolerance around polylines, in CSS pixels. */
const LINE_HIT_SLOP_PX = 8;
/**
 * A camera move that starts this soon after a wheel event is the wheel's zoom. maplibre leaves `originalEvent`
 * unset on the zoom of a single wheel notch (it first waits 40 ms to tell a mouse wheel from a trackpad).
 */
const WHEEL_GESTURE_WINDOW_MS = 300;
/**
 * Some browsers (iOS Safari) still send a `click` when the finger of a long press lifts. A click this soon
 * after that finger lifted belongs to the long press, not a tap.
 */
const LONG_PRESS_CLICK_ECHO_MS = 400;
/** Marks marker elements so map taps on them are not reported as map presses. */
const MARKER_ATTRIBUTE = 'data-wm-marker';
const STYLE_ELEMENT_ID = 'wm-map-css';

let mapLibrePromise: Promise<MapLibre> | null = null;

/** Loads maplibre once (its own chunk) and points it at the worker. */
function loadMapLibre(): Promise<MapLibre> {
  mapLibrePromise ??= import('maplibre-gl').then(
    (ml) => {
      ml.setWorkerUrl(WORKER_URL);
      return ml;
    },
    (error: unknown) => {
      mapLibrePromise = null;
      throw error;
    },
  );
  return mapLibrePromise;
}

/** Map chrome that maplibre's own stylesheet does not cover: compact themed attribution, no tap callouts. */
const MAP_CSS = `
.wm-map { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
.wm-map .maplibregl-ctrl-bottom-left, .wm-map .maplibregl-ctrl-bottom-right { bottom: var(--wm-pad-bottom, 0px); }
.wm-map .maplibregl-ctrl-bottom-left { left: var(--wm-pad-left, 0px); }
.wm-map .maplibregl-ctrl-bottom-right { right: var(--wm-pad-right, 0px); }
.wm-map .maplibregl-ctrl.maplibregl-ctrl-attrib { margin: 0 8px 6px; padding: 1px 7px; border-radius: 7px; background: var(--wm-attrib-bg); color: var(--wm-attrib-fg); font: 10px/16px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
@media (max-width: 345px) { .wm-map .maplibregl-ctrl.maplibregl-ctrl-attrib { font-size: 9px; } }
.wm-map .maplibregl-ctrl-attrib a { color: inherit; text-decoration: none; }
.wm-map .maplibregl-ctrl-attrib a:hover, .wm-map .maplibregl-ctrl-attrib a:focus-visible { text-decoration: underline; }
.wm-map .maplibregl-canvas:focus-visible { outline: 2px solid var(--wm-focus); outline-offset: -2px; }
`;

function ensureMapCss(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ELEMENT_ID)) return;
  const element = document.createElement('style');
  element.id = STYLE_ELEMENT_ID;
  element.textContent = MAP_CSS;
  document.head.appendChild(element);
}

function appLanguage(language: string | undefined): LanguageCode {
  const code = (language ?? 'en').split('-')[0];
  return SUPPORTED_LANGUAGES.find((supported) => supported === code) ?? 'en';
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

const linear = (t: number) => t;

function toLatLng(lngLat: { lng: number; lat: number }): LatLng {
  return { latitude: lngLat.lat, longitude: lngLat.lng };
}

function toLngLat(coordinate: LatLng): [number, number] {
  return [coordinate.longitude, coordinate.latitude];
}

function cameraOf(map: MapLibreMap): CameraState {
  return {
    center: toLatLng(map.getCenter()),
    zoom: fromMapLibreZoom(map.getZoom()),
    heading: normalizeHeading(map.getBearing()),
    pitch: map.getPitch(),
  };
}

/** Only the keys that are set: maplibre treats a present-but-undefined `center` or `zoom` as a value. */
function toJumpOptions(target: CameraTarget): JumpToOptions {
  const options: JumpToOptions = {};
  if (target.center) options.center = toLngLat(target.center);
  if (target.zoom !== undefined) options.zoom = toMapLibreZoom(target.zoom);
  if (target.heading !== undefined) options.bearing = target.heading;
  if (target.pitch !== undefined) options.pitch = Math.min(MAX_PITCH, Math.max(0, target.pitch));
  return options;
}

/** When the last programmatic camera move ends (ms, `performance.now()` clock). */
interface MoveChain {
  endsAt: number;
}

function moveCamera(map: MapLibreMap, target: CameraTarget, durationMs: number | undefined, chain: MoveChain): void {
  const options = toJumpOptions(target);
  const duration = Math.max(0, durationMs ?? DEFAULT_CAMERA_ANIMATION_MS);
  const now = performance.now();
  const continuesPrevious = now <= chain.endsAt + CHAINED_MOVE_GAP_MS;
  chain.endsAt = now + duration;
  if (duration === 0) {
    map.jumpTo(options);
    return;
  }
  // A camera that follows the puck fix by fix gets a new move before (or just as) the last one ends: those
  // moves are linear, so it glides at the puck's pace instead of slowing down at every fix. A fresh, short
  // move keeps maplibre's ease-in-out. (`easing` must be left out, not undefined: maplibre would call it.)
  if (continuesPrevious || duration >= LINEAR_EASING_MIN_MS) map.easeTo({ ...options, duration, easing: linear });
  else map.easeTo({ ...options, duration });
}

function fitCamera(
  map: MapLibreMap,
  coordinates: LatLng[],
  { padding, animated = true, maxZoom }: { padding?: Partial<EdgeInsets>; animated?: boolean; maxZoom?: number },
): void {
  if (coordinates.length === 0) return;
  const bounds = boundsOf(coordinates);
  const cap = maxZoom ?? (coordinates.length === 1 ? SINGLE_POINT_ZOOM : MAX_ZOOM);
  // `padding` adds to the map padding, as on Google Maps; the result is north up and flat, as on native.
  map.fitBounds(
    [
      [bounds.west, bounds.south],
      [bounds.east, bounds.north],
    ],
    {
      padding: fullInsets(padding),
      maxZoom: toMapLibreZoom(cap),
      bearing: 0,
      pitch: 0,
      animate: animated,
      duration: animated ? FIT_ANIMATION_MS : 0,
    },
  );
}

function isMarkerTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${MARKER_ATTRIBUTE}]`) !== null;
}

function setHandler(handler: { enable(): void; disable(): void; isEnabled(): boolean }, enabled: boolean): void {
  if (enabled && !handler.isEnabled()) handler.enable();
  else if (!enabled && handler.isEnabled()) handler.disable();
}

// ---------------------------------------------------------------------------------------------------------
// Overlays (polylines, circles, accuracy halo) as GeoJSON layers

type Position = [number, number];
interface LineFeature {
  type: 'Feature';
  properties: Record<string, never>;
  geometry: { type: 'LineString'; coordinates: Position[] };
}
interface PolygonFeature {
  type: 'Feature';
  properties: Record<string, never>;
  geometry: { type: 'Polygon'; coordinates: Position[][] };
}

interface OverlayDef {
  sourceId: string;
  /** Changes whenever the geometry changes (compared with `sameData`). */
  dataKey: readonly LatLng[] | string;
  data: () => LineFeature | PolygonFeature;
  layers: LayerSpecification[];
}

interface OverlayCache {
  data: Map<string, readonly LatLng[] | string>;
  layers: Map<string, string>;
  sources: Set<string>;
  /** After a style reload: look for leftover overlay sources in the style itself. */
  fullScan: boolean;
}

function newOverlayCache(): OverlayCache {
  return { data: new Map(), layers: new Map(), sources: new Set(), fullScan: true };
}

function lineFeature(coordinates: readonly LatLng[]): LineFeature {
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coordinates.map(toLngLat) } };
}

function circleFeature(center: LatLng, radiusM: number): PolygonFeature {
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circlePolygon(center, radiusM).map(toLngLat)] } };
}

function sameData(a: readonly LatLng[] | string | undefined, b: readonly LatLng[] | string): boolean {
  if (a === b) return true;
  if (a === undefined || typeof a === 'string' || typeof b === 'string' || a.length !== b.length) return false;
  return a.every((coordinate, index) => sameCoordinate(coordinate, b[index]));
}

const lineSourceId = (id: string) => `${OVERLAY_PREFIX}line-${id}`;
const lineCasingId = (id: string) => `${lineSourceId(id)}-casing`;
const circleSourceId = (id: string) => `${OVERLAY_PREFIX}circle-${id}`;
const PUCK_HALO_ID = `${OVERLAY_PREFIX}puck-accuracy`;

function circleOverlay(sourceId: string, center: LatLng, radiusM: number, fill: string, stroke?: string, strokeWidth = 1): OverlayDef {
  const layers: LayerSpecification[] = [{ id: sourceId, type: 'fill', source: sourceId, paint: { 'fill-color': fill } }];
  if (stroke && strokeWidth > 0) {
    layers.push({ id: `${sourceId}-stroke`, type: 'line', source: sourceId, paint: { 'line-color': stroke, 'line-width': strokeWidth } });
  }
  return {
    sourceId,
    dataKey: `${center.latitude},${center.longitude},${radiusM}`,
    data: () => circleFeature(center, radiusM),
    layers,
  };
}

function polylineOverlay(line: MapPolyline): OverlayDef {
  const sourceId = lineSourceId(line.id);
  const layers: LayerSpecification[] = [];
  if (line.outlineColor) {
    layers.push({
      id: lineCasingId(line.id),
      type: 'line',
      source: sourceId,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': line.outlineColor, 'line-width': line.width + 2 * (line.outlineWidth ?? DEFAULT_OUTLINE_WIDTH) },
    });
  }
  layers.push({
    id: sourceId,
    type: 'line',
    source: sourceId,
    layout: { 'line-cap': line.dashed ? 'butt' : 'round', 'line-join': 'round' },
    paint: line.dashed
      ? { 'line-color': line.color, 'line-width': line.width, 'line-dasharray': [2, 1.5] }
      : { 'line-color': line.color, 'line-width': line.width },
  });
  return { sourceId, dataKey: line.coordinates, data: () => lineFeature(line.coordinates), layers };
}

/** Everything drawn as map layers, bottom to top. Circles sit under lines of the same zIndex, like native. */
function buildOverlays(
  circles: readonly MapCircle[],
  polylines: readonly MapPolyline[],
  puck: UserLocationPuck | null | undefined,
  scheme: ColorScheme,
): OverlayDef[] {
  const ordered = overlayDrawOrder(circles, polylines).map((item) => (item.kind === 'circle' ? toCircleOverlay(item.circle) : polylineOverlay(item.line)));
  // The accuracy halo goes on top, as on native.
  const accuracy = puck?.accuracyM;
  if (puck && (puck.mode ?? 'default') === 'default' && accuracy !== undefined && accuracy >= MIN_ACCURACY_HALO_M) {
    const primary = palette[scheme].primary;
    ordered.push(circleOverlay(PUCK_HALO_ID, puck.coordinate, accuracy, withAlpha(primary, 0.1), withAlpha(primary, 0.28)));
  }
  return ordered;
}

function toCircleOverlay(circle: MapCircle): OverlayDef {
  return circleOverlay(circleSourceId(circle.id), circle.center, circle.radiusM, circle.fillColor, circle.strokeColor, circle.strokeWidth ?? 1);
}

/** Overlays go right below the slot `tuneWebMapStyle` leaves between the roads and the labels. */
function overlayBeforeId(map: MapLibreMap): string | undefined {
  return map.getLayer(OVERLAY_SLOT_ID) ? OVERLAY_SLOT_ID : undefined;
}

function syncOverlays(map: MapLibreMap, overlays: readonly OverlayDef[], cache: OverlayCache): void {
  const beforeId = overlayBeforeId(map);
  const wantedSources = new Set<string>();
  const wantedLayers: string[] = [];

  for (const overlay of overlays) {
    wantedSources.add(overlay.sourceId);
    const source = map.getSource<GeoJSONSource>(overlay.sourceId);
    if (!source) {
      map.addSource(overlay.sourceId, { type: 'geojson', data: overlay.data() });
      cache.data.set(overlay.sourceId, overlay.dataKey);
    } else if (!sameData(cache.data.get(overlay.sourceId), overlay.dataKey)) {
      void source.setData(overlay.data());
      cache.data.set(overlay.sourceId, overlay.dataKey);
    }
    cache.sources.add(overlay.sourceId);
    for (const layer of overlay.layers) {
      wantedLayers.push(layer.id);
      const key = JSON.stringify(layer);
      const exists = map.getLayer(layer.id) !== undefined;
      if (exists && cache.layers.get(layer.id) === key) continue;
      if (exists) map.removeLayer(layer.id);
      map.addLayer(layer, beforeId);
      cache.layers.set(layer.id, key);
    }
  }

  const wanted = new Set(wantedLayers);
  for (const id of map.getLayersOrder()) {
    if (id.startsWith(OVERLAY_PREFIX) && !wanted.has(id)) {
      map.removeLayer(id);
      cache.layers.delete(id);
    }
  }
  const knownSources = cache.fullScan ? Object.keys(map.getStyle().sources).filter((id) => id.startsWith(OVERLAY_PREFIX)) : [...cache.sources];
  cache.fullScan = false;
  for (const id of knownSources) {
    if (wantedSources.has(id)) continue;
    if (map.getSource(id)) map.removeSource(id);
    cache.sources.delete(id);
    cache.data.delete(id);
  }

  const current = map.getLayersOrder().filter((id) => id.startsWith(OVERLAY_PREFIX));
  if (current.join('\n') !== wantedLayers.join('\n')) {
    // Moving each layer right under the labels, bottom first, leaves them in the wanted order.
    for (const id of wantedLayers) map.moveLayer(id, beforeId);
  }
}

/** Tappable polylines under a tap, topmost first. */
function polylineAt(map: MapLibreMap, event: MapMouseEvent, polylines: readonly MapPolyline[]): MapPolyline | undefined {
  const byLayer = new Map<string, MapPolyline>();
  for (const line of polylines) {
    if (!line.onPress) continue;
    for (const id of [lineSourceId(line.id), lineCasingId(line.id)]) if (map.getLayer(id)) byLayer.set(id, line);
  }
  if (byLayer.size === 0) return undefined;
  const { x, y } = event.point;
  const features = map.queryRenderedFeatures(
    [
      [x - LINE_HIT_SLOP_PX, y - LINE_HIT_SLOP_PX],
      [x + LINE_HIT_SLOP_PX, y + LINE_HIT_SLOP_PX],
    ],
    { layers: [...byLayer.keys()] },
  );
  for (const feature of features) {
    const line = byLayer.get(feature.layer.id);
    if (line) return line;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------
// The map

interface MapRuntime {
  ml: MapLibre;
  map: MapLibreMap;
}

type Command = (map: MapLibreMap) => void;

/**
 * The touch on the map, for long presses. maplibre itself turns one finger held still for 500 ms into a
 * `contextmenu` event (iOS Safari has none; a native one during a touch is dropped), without a target.
 */
interface TouchState {
  /** A finger is on the map. */
  active: boolean;
  /** The first finger landed on a marker: its long press is not the map's. */
  onMarker: boolean;
  /** This touch already made its long press. */
  fired: boolean;
  /** `Date.now()` until which a click is the lifted finger of the last long press. */
  echoUntil: number;
}

const NO_MARKERS: AppMapMarker[] = [];
const NO_POLYLINES: MapPolyline[] = [];
const NO_CIRCLES: MapCircle[] = [];

export function AppMap({
  ref,
  style,
  testID,
  initialCamera,
  markers = NO_MARKERS,
  polylines = NO_POLYLINES,
  circles = NO_CIRCLES,
  userLocation,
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
  onReady,
}: AppMapProps & { ref?: Ref<AppMapHandle> }) {
  const { i18n } = useTranslation();
  const language = appLanguage(i18n.resolvedLanguage ?? i18n.language);
  const rtl = RTL_LANGUAGES.includes(language);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [runtime, setRuntime] = useState<MapRuntime | null>(null);
  /** Bumped on every `style.load`, so overlays are re-applied to a fresh style. */
  const [styleGeneration, setStyleGeneration] = useState(0);
  const styleReadyRef = useRef(false);
  const appliedStyleRef = useRef('');
  const overlayCacheRef = useRef<OverlayCache>(newOverlayCache());
  /** Camera command sent before the map existed; only the last one matters. */
  const pendingRef = useRef<Command | null>(null);
  const moveChainRef = useRef<MoveChain>({ endsAt: Number.NEGATIVE_INFINITY });
  const gestureRef = useRef(false);
  /** Last wheel event over the map that can zoom it (`performance.now()` clock). */
  const wheelAtRef = useRef(Number.NEGATIVE_INFINITY);
  const touchRef = useRef<TouchState>({ active: false, onMarker: false, fired: false, echoUntil: 0 });
  const { top, right, bottom, left } = fullInsets(mapPadding);
  const overlays = buildOverlays(circles, polylines, userLocation, colorScheme);

  const run = (command: Command) => {
    if (runtime) command(runtime.map);
    else pendingRef.current = command;
  };

  useImperativeHandle(ref, () => ({
    animateCamera: (target, options) => run((map) => moveCamera(map, target, options?.durationMs, moveChainRef.current)),
    fitToCoordinates: (coordinates, options) => run((map) => fitCamera(map, coordinates, options ?? {})),
    getCamera: () => Promise.resolve(runtime ? cameraOf(runtime.map) : initialCamera),
  }));

  /** Re-applies the base style when the theme or language changed (overlays are carried over). */
  const applyStyle = useEffectEvent((map: MapLibreMap) => {
    const key = `${colorScheme}|${language}`;
    if (appliedStyleRef.current === key || !styleReadyRef.current) return;
    appliedStyleRef.current = key;
    const styleUrl = webMapStyleUrl(colorScheme);
    const options = { scheme: colorScheme, language, baseUrl: styleUrl };
    map.setStyle(styleUrl, { transformStyle: (previous, next) => tuneWebMapStyle(next, options, previous) });
  });

  const handleStyleLoad = useEffectEvent((map: MapLibreMap) => {
    styleReadyRef.current = true;
    overlayCacheRef.current = newOverlayCache();
    setStyleGeneration((generation) => generation + 1);
    applyStyle(map);
  });

  const handleLoad = useEffectEvent(() => onReady?.());

  const handleGesture = useEffectEvent(() => {
    // The user took the camera: the next programmatic move (e.g. "recenter") starts afresh, eased.
    moveChainRef.current.endsAt = Number.NEGATIVE_INFINITY;
    if (gestureRef.current) return;
    gestureRef.current = true;
    onUserGesture?.();
  });

  const handleWheel = useEffectEvent(() => {
    if (zoomEnabled) wheelAtRef.current = performance.now();
  });

  /** Camera start events: the user's when maplibre says so (`originalEvent`) or right after a wheel. */
  const handleMoveStart = useEffectEvent((originalEvent: Event | undefined) => {
    if (originalEvent || performance.now() - wheelAtRef.current < WHEEL_GESTURE_WINDOW_MS) handleGesture();
  });

  const handleMoveEnd = useEffectEvent((map: MapLibreMap) => {
    gestureRef.current = false;
    onCameraIdle?.(cameraOf(map));
  });

  const handleClick = useEffectEvent((map: MapLibreMap, event: MapMouseEvent) => {
    // A click right after a long-press finger lifted is that long press, not a tap.
    if (isMarkerTarget(event.originalEvent.target) || Date.now() < touchRef.current.echoUntil) return;
    const line = polylineAt(map, event, polylines);
    if (line) line.onPress?.();
    else onPress?.(toLatLng(event.lngLat));
  });

  /** A right click, or maplibre's long press of a finger (see `TouchState`). */
  const handleContextMenu = useEffectEvent((event: MapMouseEvent) => {
    event.originalEvent.preventDefault();
    // Without a long-press handler, a held finger stays a tap.
    if (!onLongPress) return;
    const touch = touchRef.current;
    if (touch.active) {
      if (touch.onMarker || touch.fired) return;
      touch.fired = true;
    } else if (isMarkerTarget(event.originalEvent.target) || Date.now() < touch.echoUntil) return;
    onLongPress(toLatLng(event.lngLat));
  });

  const handleTouchStart = useEffectEvent((event: MapTouchEvent) => {
    // The first finger down starts a new touch (`points` holds every finger on the map).
    if (event.points.length !== 1) return;
    touchRef.current = { ...touchRef.current, active: true, onMarker: isMarkerTarget(event.originalEvent.target), fired: false };
  });

  const handleTouchEnd = useEffectEvent((event: MapTouchEvent) => {
    const touch = touchRef.current;
    if (event.originalEvent.touches.length > 0 || !touch.active) return;
    // The last finger lifted. After a long press, a click the browser sends for it now is ignored.
    touchRef.current = { active: false, onMarker: false, fired: false, echoUntil: touch.fired ? Date.now() + LONG_PRESS_CLICK_ECHO_MS : touch.echoUntil };
  });

  const createMap = useEffectEvent((ml: MapLibre, element: HTMLDivElement): MapLibreMap => {
    const scheme = colorScheme;
    const styleUrl = webMapStyleUrl(scheme);
    const options = { scheme, language, baseUrl: styleUrl };
    appliedStyleRef.current = `${scheme}|${language}`;
    const map = new ml.Map({
      container: element,
      style: styleUrl,
      transformStyle: (previous, next) => tuneWebMapStyle(next, options, previous),
      center: toLngLat(initialCamera.center),
      zoom: toMapLibreZoom(initialCamera.zoom),
      bearing: initialCamera.heading ?? 0,
      pitch: Math.min(MAX_PITCH, initialCamera.pitch ?? 0),
      maxZoom: toMapLibreZoom(MAX_ZOOM),
      maxPitch: MAX_PITCH,
      pitchWithRotate: pitchEnabled,
      attributionControl: false,
    });
    map.setPadding({ top, right, bottom, left });
    map.on('load', () => handleLoad());
    map.on('style.load', () => handleStyleLoad(map));
    map.on('moveend', () => handleMoveEnd(map));
    for (const type of ['movestart', 'dragstart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) {
      map.on(type, (event) => handleMoveStart(event.originalEvent));
    }
    map.on('click', (event) => handleClick(map, event));
    map.on('contextmenu', (event) => handleContextMenu(event));
    map.on('touchstart', (event) => handleTouchStart(event));
    map.on('touchend', (event) => handleTouchEnd(event));
    map.on('touchcancel', (event) => handleTouchEnd(event));
    map.on('error', (event) => logger.warn('map: maplibre error', event.error));
    const pending = pendingRef.current;
    pendingRef.current = null;
    pending?.(map);
    return map;
  });

  // Create the map once its container exists; maplibre itself is loaded on demand.
  useEffect(() => {
    if (!container) return;
    ensureMapCss();
    let cancelled = false;
    let created: MapLibreMap | null = null;
    // Capture phase: seen even if something inside the map stops the event.
    const onWheel = () => handleWheel();
    container.addEventListener('wheel', onWheel, { capture: true, passive: true });
    loadMapLibre().then(
      (ml) => {
        if (cancelled) return;
        try {
          created = createMap(ml, container);
          setRuntime({ ml, map: created });
        } catch (error) {
          // No WebGL (old browser, disabled GPU): the map area stays a plain background.
          logger.warn('map: could not start maplibre', error);
        }
      },
      (error: unknown) => logger.warn('map: could not load maplibre', error),
    );
    return () => {
      cancelled = true;
      container.removeEventListener('wheel', onWheel, { capture: true });
      created?.remove();
    };
  }, [container]);

  useEffect(() => {
    if (runtime) applyStyle(runtime.map);
  }, [runtime, colorScheme, language]);

  useEffect(() => {
    if (!runtime || !styleReadyRef.current) return;
    try {
      syncOverlays(runtime.map, overlays, overlayCacheRef.current);
    } catch (error) {
      // The style is being rebuilt from scratch; its `style.load` re-applies the overlays.
      styleReadyRef.current = false;
      logger.debug('map: overlays wait for the style', error);
    }
  }, [runtime, overlays, styleGeneration]);

  useEffect(() => {
    if (!runtime) return;
    const { map } = runtime;
    setHandler(map.dragPan, scrollEnabled);
    setHandler(map.scrollZoom, zoomEnabled);
    setHandler(map.doubleClickZoom, zoomEnabled);
    setHandler(map.boxZoom, zoomEnabled);
    setHandler(map.touchZoomRotate, zoomEnabled);
    if (rotateEnabled) map.touchZoomRotate.enableRotation();
    else map.touchZoomRotate.disableRotation();
    setHandler(map.dragRotate, rotateEnabled);
    setHandler(map.touchPitch, pitchEnabled);
    setHandler(map.keyboard, scrollEnabled && zoomEnabled);
    if (rotateEnabled) map.keyboard.enableRotation();
    else map.keyboard.disableRotation();
  }, [runtime, scrollEnabled, zoomEnabled, rotateEnabled, pitchEnabled]);

  useEffect(() => {
    if (!runtime) return;
    runtime.map.setPadding({ top, right, bottom, left });
  }, [runtime, top, right, bottom, left]);

  useEffect(() => {
    if (!container) return;
    const colors = palette[colorScheme];
    container.style.setProperty('--wm-pad-bottom', `${bottom}px`);
    container.style.setProperty('--wm-pad-left', `${left}px`);
    container.style.setProperty('--wm-pad-right', `${right}px`);
    container.style.setProperty('--wm-attrib-bg', withAlpha(colors.surface, 0.8));
    container.style.setProperty('--wm-attrib-fg', colors.textSecondary);
    container.style.setProperty('--wm-focus', colors.primary);
  }, [container, colorScheme, bottom, left, right]);

  // "© OpenStreetMap contributors" stays visible (never collapsed), in the reading-start corner.
  useEffect(() => {
    if (!runtime) return;
    const control = new runtime.ml.AttributionControl({ compact: false });
    const position: ControlPosition = rtl ? 'bottom-right' : 'bottom-left';
    runtime.map.addControl(control, position);
    return () => {
      // On unmount the map-creation effect (declared earlier) cleans up first and has already
      // called map.remove(); detaching a control from a removed map throws inside maplibre.
      try {
        runtime.map.removeControl(control);
      } catch {
        // The map is gone, and the control with it.
      }
    };
  }, [runtime, rtl]);

  return (
    <View style={[styles.root, { backgroundColor: webMapPalettes[colorScheme].land }, style]} testID={testID}>
      <div ref={setContainer} className="wm-map" dir="ltr" style={CONTAINER_STYLE} />
      {runtime
        ? markers.map((marker) => <WebMarker key={marker.id} ml={runtime.ml} map={runtime.map} marker={marker} />)
        : null}
      {runtime && userLocation ? <WebPuck ml={runtime.ml} map={runtime.map} puck={userLocation} colorScheme={colorScheme} /> : null}
    </View>
  );
}

const CONTAINER_STYLE = { position: 'absolute', inset: 0, overflow: 'hidden' } as const;

// ---------------------------------------------------------------------------------------------------------
// Markers: React Native content in a maplibre DOM marker

interface MarkerParts {
  element: HTMLDivElement;
  marker: MapLibreMarker;
}

/**
 * A zero-size element whose top-left corner maplibre puts on the coordinate; the content inside is shifted
 * by its own anchor (any fraction, unlike maplibre's nine named anchors).
 */
function createMarkerParts(ml: MapLibre, coordinate: LatLng, interactive: boolean): MarkerParts {
  const element = document.createElement('div');
  if (interactive) element.setAttribute(MARKER_ATTRIBUTE, '');
  else element.style.setProperty('pointer-events', 'none');
  const marker = new ml.Marker({ element, anchor: 'top-left' }).setLngLat(toLngLat(coordinate));
  return { element, marker };
}

function useMarkerParts(ml: MapLibre, map: MapLibreMap, coordinate: LatLng, interactive: boolean): MarkerParts {
  const [parts] = useState(() => createMarkerParts(ml, coordinate, interactive));
  useEffect(() => {
    parts.marker.addTo(map);
    return () => {
      parts.marker.remove();
    };
  }, [parts, map]);
  return parts;
}

interface AnchoredProps {
  anchor: { x: number; y: number };
  children: ReactNode;
}

function Anchored({ anchor, children }: AnchoredProps) {
  return (
    <View
      style={[styles.anchored, { transform: [{ translateX: `${-anchor.x * 100}%` }, { translateY: `${-anchor.y * 100}%` }] }]}
    >
      {children}
    </View>
  );
}

interface WebMarkerProps {
  ml: MapLibre;
  map: MapLibreMap;
  marker: AppMapMarker;
}

function WebMarker({ ml, map, marker }: WebMarkerProps) {
  const { element, marker: instance } = useMarkerParts(ml, map, marker.coordinate, true);
  const { latitude, longitude } = marker.coordinate;
  const rotation = marker.rotation;
  // A rotated marker turns with the map; like on Google Maps it then also lies flat when tilted.
  const flat = marker.flat === true || rotation !== undefined;
  const zIndex = marker.zIndex ?? 0;
  const onPress = marker.onPress;

  useEffect(() => {
    instance.setLngLat([longitude, latitude]);
  }, [instance, latitude, longitude]);

  useEffect(() => {
    instance.setRotation(rotation ?? 0);
    instance.setRotationAlignment(flat ? 'map' : 'viewport');
    instance.setPitchAlignment(flat ? 'map' : 'viewport');
  }, [instance, rotation, flat]);

  useEffect(() => {
    element.style.setProperty('z-index', String(zIndex));
  }, [element, zIndex]);

  const content = <MarkerContent render={marker.render} version={marker.version} />;
  return createPortal(
    <Anchored anchor={marker.anchor ?? DEFAULT_MARKER_ANCHOR}>
      {onPress ? (
        <Pressable onPress={() => onPress()} accessibilityRole="button" accessibilityLabel={marker.accessibilityLabel} style={styles.pressable}>
          {content}
        </Pressable>
      ) : (
        <View
          accessible={marker.accessibilityLabel !== undefined}
          accessibilityRole={marker.accessibilityLabel !== undefined ? 'image' : undefined}
          accessibilityLabel={marker.accessibilityLabel}
        >
          {content}
        </View>
      )}
    </Anchored>,
    element,
  );
}

interface WebPuckProps {
  ml: MapLibre;
  map: MapLibreMap;
  puck: UserLocationPuck;
  colorScheme: ColorScheme;
}

/** The user's location: glides between fixes, lies on the map, turns with the map when it has a heading. */
function WebPuck({ ml, map, puck, colorScheme }: WebPuckProps) {
  const { element, marker } = useMarkerParts(ml, map, puck.coordinate, false);
  const displayedRef = useRef(puck.coordinate);
  const { latitude, longitude } = puck.coordinate;
  const mode = puck.mode ?? 'default';
  const heading = puck.heading;
  const hasHeading = heading !== undefined;

  useEffect(() => {
    element.style.setProperty('z-index', String(PUCK_Z_INDEX));
  }, [element]);

  useEffect(() => {
    // Lies on the tilted map like the accuracy halo around it, in every mode (Google: `flat`); Apple cannot.
    marker.setPitchAlignment('map');
    marker.setRotation(heading ?? 0);
    marker.setRotationAlignment(hasHeading ? 'map' : 'viewport');
  }, [marker, heading, hasHeading]);

  useEffect(() => {
    const from = displayedRef.current;
    const to = { latitude, longitude };
    if (sameCoordinate(from, to)) return;
    if (haversineM(from, to) > PUCK_JUMP_M || prefersReducedMotion()) {
      displayedRef.current = to;
      marker.setLngLat(toLngLat(to));
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / PUCK_GLIDE_MS);
      const current = {
        latitude: from.latitude + (to.latitude - from.latitude) * t,
        longitude: from.longitude + (to.longitude - from.longitude) * t,
      };
      displayedRef.current = current;
      marker.setLngLat(toLngLat(current));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [marker, latitude, longitude]);

  return createPortal(
    <Anchored anchor={DEFAULT_MARKER_ANCHOR}>
      <UserPuck mode={mode} heading={hasHeading ? 0 : undefined} colorScheme={colorScheme} />
    </Anchored>,
    element,
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
  anchored: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  pressable: {
    cursor: 'pointer',
  },
});
