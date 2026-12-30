/**
 * Screen offsets ↔ ground, for the Apple Maps camera model of zoom.ts: a pinhole camera with a
 * MAPKIT_FIELD_OF_VIEW_DEG vertical field of view, `altitudeForZoom` metres from the camera centre along the
 * view ray, tilted by `pitch` and turned by `heading`. <AppMap> uses it when MapKit centres its camera in the
 * middle of the whole view: the camera centre of <AppMap> belongs in the middle of the area left by
 * `mapPadding`, so the native centre is moved by the difference.
 */
import type { LatLng } from '@/services/types';

import { destinationPoint } from './geometry';
import type { EdgeInsets } from './types';
import { MAPKIT_FIELD_OF_VIEW_DEG, metersPerPoint } from './zoom';

/** Points from the centre of the map view: x to the right, y down. */
export interface ScreenOffset {
  x: number;
  y: number;
}

/** The parts of a camera that decide how screen points map to the ground. */
export interface CameraPose {
  zoom: number;
  heading?: number;
  pitch?: number;
}

export const ZERO_OFFSET: ScreenOffset = { x: 0, y: 0 };

const HALF_FOV_TAN = Math.tan(((MAPKIT_FIELD_OF_VIEW_DEG / 2) * Math.PI) / 180);
/** Rays this close to the horizon of a steeply tilted camera are treated as this one (no division by ~0). */
const MIN_RAY_SLOPE = 0.05;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** The middle of the area inside `padding`, from the centre of the view. */
export function paddedCenterOffset(padding: EdgeInsets): ScreenOffset {
  return { x: (padding.left - padding.right) / 2, y: (padding.top - padding.bottom) / 2 };
}

/**
 * Where the point `offset` from the screen centre lies on the ground, from the ground point at the screen
 * centre: metres along the camera heading (`forwardM`) and to its right (`rightM`).
 */
export function groundOffset(
  offset: ScreenOffset,
  pose: CameraPose,
  latitude: number,
  viewportHeightPt: number,
): { forwardM: number; rightM: number } {
  // Ground metres per point at the screen centre (any pitch): the definition of the zoom (zoom.ts).
  const perPointM = metersPerPoint(pose.zoom, latitude);
  const pitch = toRadians(pose.pitch ?? 0);
  const tanPerPoint = HALF_FOV_TAN / (Math.max(1, viewportHeightPt) / 2);
  // A tilted camera sees nearer ground below the centre and farther ground above it.
  const nearness = Math.max(MIN_RAY_SLOPE, Math.cos(pitch) + offset.y * tanPerPoint * Math.sin(pitch));
  return {
    forwardM: (-offset.y * perPointM) / nearness,
    rightM: (offset.x * perPointM * Math.cos(pitch)) / nearness,
  };
}

/** `from` moved `forwardM` metres along `heading` and `rightM` metres to its right. */
function moveOnGround(from: LatLng, forwardM: number, rightM: number, heading: number): LatLng {
  const distanceM = Math.hypot(forwardM, rightM);
  if (distanceM === 0) return from;
  return destinationPoint(from, distanceM, heading + toDegrees(Math.atan2(rightM, forwardM)));
}

/** The coordinate shown `offset` points from the screen centre when the camera is centred on `center`. */
export function coordinateAtOffset(center: LatLng, offset: ScreenOffset, pose: CameraPose, viewportHeightPt: number): LatLng {
  const { forwardM, rightM } = groundOffset(offset, pose, center.latitude, viewportHeightPt);
  return moveOnGround(center, forwardM, rightM, pose.heading ?? 0);
}

/** The camera centre that shows `target` `offset` points from the screen centre (inverse of `coordinateAtOffset`). */
export function centerShowingAt(target: LatLng, offset: ScreenOffset, pose: CameraPose, viewportHeightPt: number): LatLng {
  const { forwardM, rightM } = groundOffset(offset, pose, target.latitude, viewportHeightPt);
  return moveOnGround(target, -forwardM, -rightM, pose.heading ?? 0);
}
