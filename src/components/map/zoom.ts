/**
 * Zoom ↔ ground-scale helpers for <AppMap>.
 *
 * Every zoom in the app uses the Google Maps scale: at zoom z the world is 256·2^z points wide
 * (react-native-maps on Android and on iOS with Google). MapLibre on web uses 512 px tiles, so the same
 * view is one level lower there (`toMapLibreZoom`). Apple Maps has no zoom, only a camera distance
 * ("altitude"), converted with `altitudeForZoom` / `zoomForAltitude`.
 */
import type { Bounds, LatLng } from '@/services/types';

import type { EdgeInsets } from './types';

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 22;

/** Equatorial circumference used by Web Mercator (WGS84 semi-major axis). */
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const TILE_SIZE_PT = 256;
/** Web Mercator stops here; beyond it cos(latitude) collapses towards 0. */
const MAX_LATITUDE = 85.05112878;
/**
 * Vertical field of view of the MapKit camera. 30° is the value Mapbox's MKMapCamera-compatible API uses
 * to turn zoom levels into altitudes, so Apple Maps shows the same ground as Google at a given zoom.
 */
export const MAPKIT_FIELD_OF_VIEW_DEG = 30;
/** Share of the viewport's shorter side that `zoomForRadius` gives to the circle's diameter. */
const RADIUS_FIT_SHARE = 0.8;
/** Portrait phone viewports are about this wide relative to their height (390 × 844 pt). */
const PHONE_WIDTH_RATIO = 0.46;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Clamps to the supported range; NaN becomes the minimum, ±Infinity the matching end. */
function clampZoom(zoom: number): number {
  if (Number.isNaN(zoom)) return MIN_ZOOM;
  return clamp(zoom, MIN_ZOOM, MAX_ZOOM);
}

function cosLatitude(latitude: number): number {
  return Math.cos((clamp(latitude, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI) / 180);
}

/** Ground metres covered by one screen point at this zoom and latitude. */
export function metersPerPoint(zoom: number, latitude: number): number {
  return (EARTH_CIRCUMFERENCE_M * cosLatitude(latitude)) / (TILE_SIZE_PT * 2 ** zoom);
}

/** The zoom at which one screen point covers `meters` of ground. */
function zoomForMetersPerPoint(meters: number, latitude: number): number {
  return clampZoom(Math.log2((EARTH_CIRCUMFERENCE_M * cosLatitude(latitude)) / (TILE_SIZE_PT * meters)));
}

/**
 * Zoom that shows a circle of `radiusM` around the camera centre with comfortable margins: the circle's
 * diameter spans 80% of the viewport's shorter side. Without a width, a portrait phone shape is assumed
 * (width = 0.46 × height), so the circle also fits horizontally.
 */
export function zoomForRadius(
  radiusM: number,
  latitude: number,
  viewportHeightPt: number,
  viewportWidthPt: number = viewportHeightPt * PHONE_WIDTH_RATIO,
): number {
  const sidePt = Math.max(1, Math.min(viewportHeightPt, viewportWidthPt)) * RADIUS_FIT_SHARE;
  const diameterM = Math.max(1, 2 * radiusM);
  return zoomForMetersPerPoint(diameterM / sidePt, latitude);
}

const HALF_FOV_TAN = Math.tan((MAPKIT_FIELD_OF_VIEW_DEG / 2) * (Math.PI / 180));

/**
 * Apple Maps camera distance (metres from the camera to the centre of the map) that shows the same
 * ground as `zoom` does on Google Maps, for a map view `viewportHeightPt` tall. Equal to the camera
 * altitude when the map is not tilted.
 */
export function altitudeForZoom(zoom: number, latitude: number, viewportHeightPt: number): number {
  const visibleHeightM = metersPerPoint(zoom, latitude) * Math.max(1, viewportHeightPt);
  return visibleHeightM / 2 / HALF_FOV_TAN;
}

/** Inverse of `altitudeForZoom`. */
export function zoomForAltitude(altitudeM: number, latitude: number, viewportHeightPt: number): number {
  const visibleHeightM = 2 * Math.max(0, altitudeM) * HALF_FOV_TAN;
  return zoomForMetersPerPoint(visibleHeightM / Math.max(1, viewportHeightPt), latitude);
}

/** Web Mercator x in 0..1 (west → east). */
function mercatorX(longitude: number): number {
  return (longitude + 180) / 360;
}

/** Web Mercator y in 0..1 (north → south). */
function mercatorY(latitude: number): number {
  const sin = Math.sin((clamp(latitude, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

/** Inverse of `mercatorY`. */
function latitudeForMercatorY(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/**
 * Highest zoom at which `bounds` fit in a viewport of `size`, minus `padding` on each side.
 * A single point (zero-size bounds) returns MAX_ZOOM; callers usually cap it with a `maxZoom`.
 */
export function zoomForBounds(
  bounds: Bounds,
  size: { width: number; height: number },
  padding: Partial<EdgeInsets> = {},
): number {
  const availableWidth = Math.max(1, size.width - (padding.left ?? 0) - (padding.right ?? 0));
  const availableHeight = Math.max(1, size.height - (padding.top ?? 0) - (padding.bottom ?? 0));
  const dx = Math.abs(mercatorX(bounds.east) - mercatorX(bounds.west));
  const dy = Math.abs(mercatorY(bounds.south) - mercatorY(bounds.north));
  const zoomX = dx > 0 ? Math.log2(availableWidth / (dx * TILE_SIZE_PT)) : MAX_ZOOM;
  const zoomY = dy > 0 ? Math.log2(availableHeight / (dy * TILE_SIZE_PT)) : MAX_ZOOM;
  return clampZoom(Math.min(zoomX, zoomY));
}

/**
 * Camera centre of a flat, north-up view at `zoom` that shows the middle of `bounds` (on the Mercator map)
 * `offset` points away from the camera centre (x right, y down). The offset is not zero when a fit's
 * padding is uneven: the bounds then sit in the middle of the padded area, off the camera centre.
 */
export function centerForBounds(bounds: Bounds, zoom: number, offset: { x: number; y: number } = { x: 0, y: 0 }): LatLng {
  const longitude = (bounds.west + bounds.east) / 2;
  const middleY = bounds.north === bounds.south ? null : (mercatorY(bounds.north) + mercatorY(bounds.south)) / 2;
  if (offset.x === 0 && offset.y === 0) {
    return { latitude: middleY === null ? bounds.north : latitudeForMercatorY(middleY), longitude };
  }
  const worldSizePt = TILE_SIZE_PT * 2 ** zoom;
  return {
    latitude: latitudeForMercatorY((middleY ?? mercatorY(bounds.north)) - offset.y / worldSizePt),
    longitude: longitude - (offset.x / worldSizePt) * 360,
  };
}

/** MapLibre draws 512 px tiles: the same view is one zoom level lower than on Google Maps. */
export function toMapLibreZoom(zoom: number): number {
  return zoom - 1;
}

export function fromMapLibreZoom(zoom: number): number {
  return zoom + 1;
}
