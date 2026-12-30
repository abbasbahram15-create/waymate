/** Small helpers shared by the native and web <AppMap>. */
import { memo, type ReactNode } from 'react';

import type { LatLng } from '@/services/types';

import type { CameraState, EdgeInsets, MapCircle, MapPolyline } from './types';

/** Contract default: the centre of the content sits on the coordinate. */
export const DEFAULT_MARKER_ANCHOR = { x: 0.5, y: 0.5 } as const;
/** The user's puck is drawn above every marker. */
export const PUCK_Z_INDEX = 100_000;
/** The accuracy halo shows only when GPS is meaningfully uncertain. */
export const MIN_ACCURACY_HALO_M = 15;
/** Casing drawn around a polyline when `outlineColor` is set without `outlineWidth`. */
export const DEFAULT_OUTLINE_WIDTH = 2;
/** A new location fix glides the puck there over about one GPS tick… */
export const PUCK_GLIDE_MS = 1000;
/** …unless it is further than this (first fix, a restarted demo drive): then it jumps. */
export const PUCK_JUMP_M = 250;
/** Camera animation length when the caller gives none. */
export const DEFAULT_CAMERA_ANIMATION_MS = 500;
/** Zoom used to frame a single coordinate when `fitToCoordinates` gets no `maxZoom`. */
export const SINGLE_POINT_ZOOM = 16;

export function fullInsets(insets: Partial<EdgeInsets> | undefined): EdgeInsets {
  return { top: insets?.top ?? 0, right: insets?.right ?? 0, bottom: insets?.bottom ?? 0, left: insets?.left ?? 0 };
}

export function addInsets(a: EdgeInsets, b: Partial<EdgeInsets> | undefined): EdgeInsets {
  const extra = fullInsets(b);
  return { top: a.top + extra.top, right: a.right + extra.right, bottom: a.bottom + extra.bottom, left: a.left + extra.left };
}

/** A circle or a polyline of the contract. */
export type MapOverlay = { kind: 'circle'; circle: MapCircle } | { kind: 'line'; line: MapPolyline };

/**
 * Circles and polylines in the order every map draws them, bottom first: ascending `zIndex`, a circle under
 * a line of the same `zIndex`, then the order they were given in. Google Maps gets this order from the
 * native `zIndex`; Apple Maps (insertion order) and the web map (layer order) add them in this order.
 */
export function overlayDrawOrder(circles: readonly MapCircle[], polylines: readonly MapPolyline[]): MapOverlay[] {
  const items = [
    ...circles.map((circle, index) => ({ z: circle.zIndex ?? 0, rank: 0, index, overlay: { kind: 'circle', circle } as const })),
    ...polylines.map((line, index) => ({ z: line.zIndex ?? 0, rank: 1, index, overlay: { kind: 'line', line } as const })),
  ];
  return items.sort((a, b) => a.z - b.z || a.rank - b.rank || a.index - b.index).map(({ overlay }) => overlay);
}

/** A React key for an overlay that never clashes between a circle and a line with the same `id`. */
export function overlayKey(overlay: MapOverlay): string {
  return overlay.kind === 'circle' ? `circle:${overlay.circle.id}` : `line:${overlay.line.id}`;
}

export function normalizeHeading(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

export function sameCoordinate(a: LatLng, b: LatLng): boolean {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

export function cameraEquals(a: CameraState, b: CameraState): boolean {
  return (
    sameCoordinate(a.center, b.center) &&
    Math.abs(a.zoom - b.zoom) < 1e-3 &&
    Math.abs((a.heading ?? 0) - (b.heading ?? 0)) < 1e-2 &&
    Math.abs((a.pitch ?? 0) - (b.pitch ?? 0)) < 1e-2
  );
}

interface MarkerContentProps {
  render: () => ReactNode;
  /** Only a change of this value re-renders the content (contract: `MapMarker.version`). */
  version: string | number | undefined;
}

/** Calls `render()` again only when `version` changes, so markers are not redrawn on every map update. */
export const MarkerContent = memo(
  function MarkerContent({ render }: MarkerContentProps) {
    return render();
  },
  (previous, next) => previous.version === next.version,
);
