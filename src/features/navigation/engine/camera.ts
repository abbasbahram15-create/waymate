/** Navigation camera: zoom follows speed, the puck sits in the lower third. */
import type { EdgeInsets } from '@/components/map';

export const NAV_PITCH = 50;
const ZOOM_STANDING = 17.5;
const ZOOM_FAST = 15;
const FAST_KMH = 130;

/** 17.5 standing, 15 at 130 km/h and above, in between linearly. */
export function zoomForSpeed(kmh: number): number {
  const speed = Number.isFinite(kmh) ? Math.max(0, Math.min(FAST_KMH, kmh)) : 0;
  return ZOOM_STANDING - ((ZOOM_STANDING - ZOOM_FAST) * speed) / FAST_KMH;
}

/**
 * Map padding that puts the map centre (the puck) at about two thirds of the screen height. The
 * camera centres in the free area: (top + height - bottom) / 2 = 2/3 height.
 */
export function navigationPadding(screenHeight: number): Partial<EdgeInsets> {
  return { top: Math.round(screenHeight * 0.36), bottom: Math.round(screenHeight * 0.03) };
}
