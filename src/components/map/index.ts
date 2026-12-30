/**
 * Maps for every screen. Import from '@/components/map' only; never from react-native-maps or maplibre-gl.
 * `AppMap` resolves to app-map.tsx on iOS/Android and app-map.web.tsx on the web (same props and handle).
 */
export { AppMap } from './app-map';
export type {
  AppMapHandle,
  AppMapProps,
  CameraState,
  CameraTarget,
  EdgeInsets,
  MapCircle,
  MapMarker,
  MapPolyline,
  UserLocationPuck,
} from './types';

export { MAP_PIN_ANCHOR, MAP_PIN_SIZES, MapPin, type MapIconSpec, type MapPinProps, type MapPinSize } from './map-pin';
export { CAR_GLYPH_ANCHOR, CarGlyph, type CarGlyphKind, type CarGlyphProps } from './car-glyph';
export { USER_PUCK_SIZE, UserPuck, type UserPuckProps } from './user-puck';

export { MAX_ZOOM, MIN_ZOOM, altitudeForZoom, metersPerPoint, zoomForAltitude, zoomForBounds, zoomForRadius } from './zoom';
export { boundsCenter, boundsOf, circlePolygon, destinationPoint, haversineM } from './geometry';
export { withAlpha } from './colors';
export { googleMapStyleDark, googleMapStyleLight, googleMapStyles } from './google-styles';
export { webMapPalettes, type WebMapPalette } from './web-style';
