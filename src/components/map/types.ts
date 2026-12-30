/**
 * <AppMap> contract — one API, two implementations:
 *   app-map.tsx      native (iOS/Android) via react-native-maps (Google Maps; Apple Maps on iOS when no Google key)
 *   app-map.web.tsx  web via maplibre-gl (OpenStreetMap vector tiles)
 *
 * CONTRACT FILE: navigation, reports, rides and chat screens all render maps through this API only.
 * Never import react-native-maps or maplibre-gl anywhere else.
 */
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import type { LatLng } from '@/services/types';

export interface EdgeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CameraTarget {
  center?: LatLng;
  /** Web-mercator zoom, 0..20 (Google/MapLibre scale). Converted to altitude for Apple Maps. */
  zoom?: number;
  /** Map rotation, degrees clockwise from north. */
  heading?: number;
  /** Tilt, degrees 0..60. */
  pitch?: number;
}

export type CameraState = Required<Pick<CameraTarget, 'center' | 'zoom'>> & Pick<CameraTarget, 'heading' | 'pitch'>;

export interface MapMarker {
  id: string;
  coordinate: LatLng;
  /** Marker content as React Native views. Keep it small (≤ 64×64) and cheap. */
  render: () => ReactNode;
  /**
   * Change this value whenever the rendered content changes (selection state, count badge...).
   * Native maps cache marker bitmaps, so content is only re-drawn when `version` changes.
   */
  version?: string | number;
  /** Point of the content that sits on the coordinate, 0..1. Default { x: 0.5, y: 0.5 }; pins use { x: 0.5, y: 1 }. */
  anchor?: { x: number; y: number };
  zIndex?: number;
  /** Degrees clockwise from north; rotates with the map (car heading arrows). */
  rotation?: number;
  /** Lie flat on the map when tilted (heading arrows). */
  flat?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export interface MapPolyline {
  id: string;
  coordinates: LatLng[];
  color: string;
  /** Line width in points. */
  width: number;
  /** Optional casing drawn under the line (route outline). */
  outlineColor?: string;
  outlineWidth?: number;
  dashed?: boolean;
  zIndex?: number;
  onPress?: () => void;
}

export interface MapCircle {
  id: string;
  center: LatLng;
  radiusM: number;
  fillColor: string;
  strokeColor?: string;
  strokeWidth?: number;
  zIndex?: number;
}

export interface UserLocationPuck {
  coordinate: LatLng;
  /** Degrees; draws a direction cone/arrow when present. */
  heading?: number;
  accuracyM?: number;
  /** `navigating` draws the larger arrow puck used during turn-by-turn. */
  mode?: 'default' | 'navigating';
}

export interface AppMapHandle {
  animateCamera(target: CameraTarget, opts?: { durationMs?: number }): void;
  fitToCoordinates(
    coordinates: LatLng[],
    opts?: { padding?: Partial<EdgeInsets>; animated?: boolean; maxZoom?: number },
  ): void;
  getCamera(): Promise<CameraState>;
}

export interface AppMapProps {
  style?: StyleProp<ViewStyle>;
  initialCamera: CameraState;
  markers?: MapMarker[];
  polylines?: MapPolyline[];
  circles?: MapCircle[];
  /**
   * The app always draws its own puck (so simulated "demo drive" positions look identical to GPS).
   * Pass null/undefined to hide it.
   */
  userLocation?: UserLocationPuck | null;
  /** Live traffic layer of the base map (Google/Apple). Ignored on web. */
  showsTraffic?: boolean;
  colorScheme: 'light' | 'dark';
  /** Space covered by UI overlays; the camera centres in the remaining area. */
  mapPadding?: Partial<EdgeInsets>;
  rotateEnabled?: boolean;
  pitchEnabled?: boolean;
  scrollEnabled?: boolean;
  zoomEnabled?: boolean;
  onPress?: (coordinate: LatLng) => void;
  onLongPress?: (coordinate: LatLng) => void;
  /** User started panning/zooming/rotating (exit "follow me" mode). */
  onUserGesture?: () => void;
  /** Camera stopped moving (after gestures or animations). */
  onCameraIdle?: (camera: CameraState) => void;
  onReady?: () => void;
  testID?: string;
}
