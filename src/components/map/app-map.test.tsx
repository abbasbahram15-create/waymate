/**
 * Native <AppMap> on iOS without a Google key (Apple Maps), rendered against a react-native-maps double:
 * the camera is converted to an altitude, anchors become `centerOffset`, overlays keep their z-order,
 * camera commands wait for the map, the puck glides, and only the user's camera moves count as gestures.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createRef } from 'react';
import { View } from 'react-native';

import { palette, reportColors } from '@/theme/tokens';

import { AppMap } from './app-map';
import { centerShowingAt } from './camera-offset';
import { boundsOf } from './geometry';
import { DEFAULT_CAMERA_ANIMATION_MS, PUCK_Z_INDEX, SINGLE_POINT_ZOOM } from './shared';
import { mapCalls, markerCalls } from './testing/maps-mock';
import type { AppMapHandle, AppMapProps } from './types';
import { altitudeForZoom, centerForBounds, zoomForBounds } from './zoom';

jest.mock('react-native-maps', () => jest.requireActual('./testing/maps-mock'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { hasGoogleMapsIosKey: false } } } }));

const A = { latitude: 33.3152, longitude: 44.4209 };
const B = { latitude: 33.3154, longitude: 44.421 };
const FAR = { latitude: 33.34, longitude: 44.45 };
const CAMERA = { center: A, zoom: 14 };
const SIZE = { width: 390, height: 800 };
const REGION = { ...A, latitudeDelta: 0.01, longitudeDelta: 0.01 };
const VIEW_CENTRE = { x: SIZE.width / 2, y: SIZE.height / 2 };

/** A coordinate matcher with a tolerance of about a centimetre. */
function near(coordinate: { latitude: number; longitude: number }) {
  return { latitude: expect.closeTo(coordinate.latitude, 7), longitude: expect.closeTo(coordinate.longitude, 7) };
}

function mapElement(props: Partial<AppMapProps> = {}, ref?: React.Ref<AppMapHandle>) {
  return <AppMap ref={ref} testID="map" initialCamera={CAMERA} colorScheme="light" {...props} />;
}

/**
 * Circles and lines bottom to top as Apple Maps draws them: in the order they were added to the map
 * (`insertedAt` of the double). The accuracy halo is the circle at the puck's z-index.
 */
function appleDrawOrder(): string[] {
  return screen
    .getAllByTestId(/^(circle|polyline)$/)
    .sort((a, b) => Number(a.props.insertedAt) - Number(b.props.insertedAt))
    .map((overlay) => {
      if (overlay.props.testID === 'polyline') return `line ${String(overlay.props.strokeColor)}`;
      return overlay.props.zIndex === PUCK_Z_INDEX ? 'halo' : `circle ${String(overlay.props.radius)}`;
    });
}

/** Renders the map and gives it a size (the native map only mounts once it is laid out). */
async function renderMap(props: Partial<AppMapProps> = {}, ref?: React.Ref<AppMapHandle>) {
  const result = await render(mapElement(props, ref));
  await fireEvent(screen.getByTestId('map'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, ...SIZE } } });
  return { ...result, map: screen.getByTestId('native-map') };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('AppMap on Apple Maps (iOS without a Google key)', () => {
  it('mounts after layout with the muted Apple map, no system puck, and the camera as an altitude', async () => {
    await render(mapElement());
    expect(screen.queryByTestId('native-map')).toBeNull();
    await fireEvent(screen.getByTestId('map'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, ...SIZE } } });
    const map = screen.getByTestId('native-map');
    expect(map.props.provider).toBeUndefined();
    expect(map.props.mapType).toBe('mutedStandard');
    expect(map.props.customMapStyle).toBeUndefined();
    expect(map.props.userInterfaceStyle).toBe('light');
    expect(map.props.showsUserLocation).toBe(false);
    expect(map.props.initialCamera.zoom).toBeUndefined();
    expect(map.props.initialCamera.altitude).toBeCloseTo(altitudeForZoom(14, A.latitude, SIZE.height), 3);
  });

  it('draws circles and lines bottom to top by zIndex, each line on top of its casing', async () => {
    await renderMap({
      circles: [{ id: 'area', center: A, radiusM: 500, fillColor: palette.light.primarySoft }],
      polylines: [
        { id: 'route', coordinates: [A, B], color: palette.light.primary, width: 7, outlineColor: palette.light.routeCasing, zIndex: 2 },
        { id: 'alternative', coordinates: [A, B], color: palette.light.routeAlternative, width: 6, zIndex: 1 },
      ],
    });
    expect(screen.getByTestId('circle').props.radius).toBe(500);
    const lines = screen.getAllByTestId('polyline');
    expect(lines.map((line) => line.props.strokeColor)).toEqual([
      palette.light.routeAlternative,
      palette.light.routeCasing,
      palette.light.primary,
    ]);
    // Casing = line width + the default 2 pt on each side.
    expect(lines[1].props.strokeWidth).toBe(11);
  });

  it('adds circles and lines in one zIndex order with the accuracy halo last, also after the overlays change', async () => {
    const area = { id: 'area', center: A, radiusM: 500, fillColor: palette.light.primarySoft };
    const zone = { id: 'zone', center: B, radiusM: 300, fillColor: palette.light.primarySoft, zIndex: 3 };
    const route = { id: 'route', coordinates: [A, B], color: palette.light.primary, width: 7, zIndex: 2 };
    const alternative = { id: 'alternative', coordinates: [A, FAR], color: palette.light.routeAlternative, width: 6, zIndex: 1 };
    const userLocation = { coordinate: A, accuracyM: 40 };
    const { rerender } = await renderMap({ circles: [zone, area], polylines: [route], userLocation });
    // A circle with a higher zIndex goes above a line, as on Google Maps and the web.
    expect(appleDrawOrder()).toEqual(['circle 500', `line ${palette.light.primary}`, 'circle 300', 'halo']);

    // Another route changes the order: every overlay is added again, in order, and the halo stays on top.
    await rerender(mapElement({ circles: [zone, area], polylines: [route, alternative], userLocation }));
    expect(appleDrawOrder()).toEqual([
      'circle 500',
      `line ${palette.light.routeAlternative}`,
      `line ${palette.light.primary}`,
      'circle 300',
      'halo',
    ]);
  });

  it('puts a pin tip on its coordinate with centerOffset and routes presses to the marker', async () => {
    const onPress = jest.fn();
    const onMapPress = jest.fn();
    const { map } = await renderMap({
      onPress: onMapPress,
      markers: [
        {
          id: 'pin',
          coordinate: A,
          anchor: { x: 0.5, y: 1 },
          onPress,
          accessibilityLabel: 'Police report',
          render: () => <View testID="pin-content" style={{ width: 60, height: 54, backgroundColor: reportColors.police }} />,
        },
      ],
    });
    const marker = screen.getByTestId('marker-pin');
    expect(marker.props.anchor).toBeUndefined();
    expect(marker.props.accessibilityRole).toBe('button');
    const content = screen.getByTestId('pin-content').parent;
    if (!content) throw new Error('marker content wrapper missing');
    await fireEvent(content, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 60, height: 54 } } });
    expect(screen.getByTestId('marker-pin').props.centerOffset).toEqual({ x: 0, y: -27 });

    await fireEvent(marker, 'press');
    expect(onPress).toHaveBeenCalledTimes(1);
    // The map also reports marker taps; they must not count as map presses.
    await fireEvent(map, 'press', { nativeEvent: { coordinate: A, action: 'marker-press' } });
    expect(onMapPress).not.toHaveBeenCalled();
    await fireEvent(map, 'press', { nativeEvent: { coordinate: B, action: 'press' } });
    expect(onMapPress).toHaveBeenCalledWith(B);
  });

  it('counts a tap on a tappable route once, though Apple Maps also reports it as a map tap', async () => {
    const onRoutePress = jest.fn();
    const onMapPress = jest.fn();
    const { map } = await renderMap({
      onPress: onMapPress,
      polylines: [
        { id: 'route', coordinates: [A, B], color: palette.light.primary, width: 7, zIndex: 2 },
        { id: 'alternative', coordinates: [A, FAR], color: palette.light.routeAlternative, width: 6, outlineColor: palette.light.routeCasing, zIndex: 1, onPress: onRoutePress },
      ],
    });
    const [casing, alternative, route] = screen.getAllByTestId('polyline');
    await fireEvent(alternative, 'press', { coordinate: B });
    await fireEvent(casing, 'press', { coordinate: B });
    expect(onRoutePress).toHaveBeenCalledTimes(2);
    expect(onMapPress).not.toHaveBeenCalled();

    // Later, a tap on a route that is not tappable is a map tap.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await fireEvent(route, 'press', { coordinate: A });
    expect(onMapPress).toHaveBeenCalledTimes(1);
    expect(onMapPress).toHaveBeenCalledWith(A);
    await fireEvent(map, 'press', { nativeEvent: { action: 'press', coordinate: B } });
    expect(onMapPress).toHaveBeenLastCalledWith(B);
  });

  it('counter-rotates rotated markers by the camera heading (Apple Maps cannot rotate them)', async () => {
    const ref = createRef<AppMapHandle>();
    const { map } = await renderMap(
      { markers: [{ id: 'car', coordinate: A, rotation: 90, render: () => <View testID="car-content" /> }] },
      ref,
    );
    const marker = screen.getByTestId('marker-car');
    expect(marker.props.rotation).toBeUndefined();
    await fireEvent(map, 'mapReady');
    await act(async () => ref.current?.animateCamera({ heading: 30 }, { durationMs: 0 }));
    const wrapper = screen.getByTestId('car-content').parent;
    expect(wrapper?.props.style).toEqual(expect.arrayContaining([{ transform: [{ rotate: '60deg' }] }]));
  });

  it('draws its own puck above everything; it glides to near fixes and jumps to far ones', async () => {
    const { rerender } = await renderMap({ userLocation: { coordinate: A, heading: 45, mode: 'navigating' } });
    const puck = screen.getByTestId('marker-wm-user-puck');
    expect(puck.props.tappable).toBe(false);
    expect(puck.props.zIndex).toBe(PUCK_Z_INDEX);

    await rerender(mapElement({ userLocation: { coordinate: B, heading: 45, mode: 'navigating' } }));
    expect(markerCalls.animateMarkerToCoordinate).toHaveBeenCalledWith(B, 1000);
    await rerender(mapElement({ userLocation: { coordinate: FAR, heading: 45, mode: 'navigating' } }));
    expect(markerCalls.setCoordinates).toHaveBeenCalledWith(FAR);
    expect(markerCalls.animateMarkerToCoordinate).toHaveBeenCalledTimes(1);
  });

  it('queues camera commands until the map is ready, then sends altitudes; 0 ms jumps', async () => {
    const ref = createRef<AppMapHandle>();
    const onReady = jest.fn();
    const { map } = await renderMap({ onReady }, ref);
    await act(async () => ref.current?.animateCamera({ center: B, zoom: 16 }, { durationMs: 800 }));
    expect(mapCalls.animateCamera).not.toHaveBeenCalled();

    await fireEvent(map, 'mapReady');
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(mapCalls.animateCamera).toHaveBeenCalledWith(
      expect.objectContaining({ center: B, heading: 0, pitch: 0, altitude: expect.closeTo(altitudeForZoom(16, B.latitude, SIZE.height), 3) }),
      { duration: 800 },
    );

    await act(async () => ref.current?.animateCamera({ zoom: 15 }, { durationMs: 0 }));
    expect(mapCalls.setCamera).toHaveBeenCalledTimes(1);
    // Without map padding there is nothing to measure about where MapKit centres the camera.
    expect(mapCalls.pointForCoordinate).not.toHaveBeenCalled();
  });

  it('keeps the camera centre in the area left by mapPadding when MapKit centres the whole view', async () => {
    const ref = createRef<AppMapHandle>();
    const onReady = jest.fn();
    const onCameraIdle = jest.fn();
    // Top 100, bottom 300: the middle of the visible area is 100 pt above the middle of the view.
    const mapPadding = { top: 100, bottom: 300 };
    const above = { x: 0, y: -100 };
    const nativeStart = centerShowingAt(A, above, { zoom: 14 }, SIZE.height);
    mapCalls.getCamera.mockResolvedValue({ center: nativeStart, altitude: altitudeForZoom(14, A.latitude, SIZE.height), heading: 0, pitch: 0 });
    mapCalls.pointForCoordinate.mockResolvedValue(VIEW_CENTRE);
    const { map, rerender } = await renderMap({ mapPadding, onReady, onCameraIdle }, ref);
    // MapKit has not been measured yet: the start camera assumes it centres the whole view.
    expect(map.props.initialCamera.center).toEqual(near(nativeStart));

    await fireEvent(map, 'mapReady');
    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));
    expect(mapCalls.pointForCoordinate).toHaveBeenCalledWith(nativeStart);
    // The assumption held: the start camera is not sent again.
    expect(mapCalls.setCamera).not.toHaveBeenCalled();

    const pose = { zoom: 16, heading: 40, pitch: 30 };
    await act(async () => ref.current?.animateCamera({ center: B, ...pose }, { durationMs: 800 }));
    expect(mapCalls.animateCamera).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: near(centerShowingAt(B, above, pose, SIZE.height)), heading: 40, pitch: 30 }),
      { duration: 800 },
    );

    // Reading the camera back asks the map which coordinate is in the middle of the visible area.
    mapCalls.getCamera.mockResolvedValue({
      center: centerShowingAt(B, above, pose, SIZE.height),
      altitude: altitudeForZoom(16, B.latitude, SIZE.height) * Math.cos(Math.PI / 6),
      heading: 40,
      pitch: 30,
    });
    mapCalls.coordinateForPoint.mockResolvedValue(B);
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);
    await fireEvent(map, 'regionChangeComplete', REGION, {});
    await waitFor(() => expect(onCameraIdle).toHaveBeenCalledTimes(1));
    expect(mapCalls.coordinateForPoint).toHaveBeenCalledWith({ x: VIEW_CENTRE.x, y: VIEW_CENTRE.y - 100 });
    expect(onCameraIdle.mock.calls[0][0].center).toEqual(B);
    expect(onCameraIdle.mock.calls[0][0].zoom).toBeCloseTo(16, 3);

    // When the padding changes, the camera centre moves to the middle of the new visible area.
    await rerender(mapElement({ mapPadding: { top: 100, bottom: 100 }, onReady, onCameraIdle }, ref));
    expect(mapCalls.setCamera).toHaveBeenCalledTimes(1);
    expect(mapCalls.setCamera).toHaveBeenLastCalledWith(expect.objectContaining({ center: B, heading: 40, pitch: 30 }));
  });

  it('lets MapKit centre the camera itself when it does so inside mapPadding', async () => {
    const ref = createRef<AppMapHandle>();
    const onReady = jest.fn();
    const mapPadding = { top: 100, bottom: 300 };
    const nativeStart = centerShowingAt(A, { x: 0, y: -100 }, { zoom: 14 }, SIZE.height);
    mapCalls.getCamera.mockResolvedValue({ center: nativeStart, altitude: altitudeForZoom(14, A.latitude, SIZE.height), heading: 0, pitch: 0 });
    // The camera centre shows up in the middle of the padded area.
    mapCalls.pointForCoordinate.mockResolvedValue({ x: VIEW_CENTRE.x, y: VIEW_CENTRE.y - 100 });
    const { map } = await renderMap({ mapPadding, onReady }, ref);

    await fireEvent(map, 'mapReady');
    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));
    // The start camera assumed otherwise: it is sent again, unshifted.
    await waitFor(() => expect(mapCalls.setCamera).toHaveBeenCalledTimes(1));
    expect(mapCalls.setCamera).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: A, altitude: expect.closeTo(altitudeForZoom(14, A.latitude, SIZE.height), 3) }),
    );

    await act(async () => ref.current?.animateCamera({ center: B, zoom: 16 }, { durationMs: 800 }));
    expect(mapCalls.animateCamera).toHaveBeenLastCalledWith(expect.objectContaining({ center: B }), { duration: 800 });
  });

  it('fits coordinates in the area left by the map padding and the extra padding', async () => {
    const ref = createRef<AppMapHandle>();
    const onReady = jest.fn();
    // Top 100, bottom 140: the visible area's middle is 20 pt above the view's.
    const mapPadding = { top: 100, bottom: 140 };
    const above = { x: 0, y: -20 };
    mapCalls.getCamera.mockResolvedValue({ center: A, altitude: altitudeForZoom(14, A.latitude, SIZE.height), heading: 0, pitch: 0 });
    mapCalls.pointForCoordinate.mockResolvedValue(VIEW_CENTRE);
    const { map } = await renderMap({ mapPadding, onReady }, ref);
    await fireEvent(map, 'mapReady');
    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));

    await act(async () => ref.current?.fitToCoordinates([A, FAR], { padding: { top: 10, right: 20, bottom: 10, left: 20 } }));
    // No native fit: MapKit's own fit does not know how it treats the padding.
    expect(mapCalls.fitToCoordinates).not.toHaveBeenCalled();
    const bounds = boundsOf([A, FAR]);
    const zoom = zoomForBounds(bounds, SIZE, { top: 110, right: 20, bottom: 150, left: 20 });
    const center = centerForBounds(bounds, zoom);
    expect(mapCalls.animateCamera).toHaveBeenLastCalledWith(
      {
        center: near(centerShowingAt(center, above, { zoom }, SIZE.height)),
        heading: 0,
        pitch: 0,
        altitude: expect.closeTo(altitudeForZoom(zoom, center.latitude, SIZE.height), 3),
      },
      { duration: DEFAULT_CAMERA_ANIMATION_MS },
    );

    // Uneven extra padding puts a single point in the middle of what is left.
    await act(async () => ref.current?.fitToCoordinates([B], { padding: { bottom: 40 }, animated: false }));
    const pointCenter = centerForBounds(boundsOf([B]), SINGLE_POINT_ZOOM, { x: 0, y: -20 });
    expect(mapCalls.setCamera).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: near(centerShowingAt(pointCenter, above, { zoom: SINGLE_POINT_ZOOM }, SIZE.height)) }),
    );
  });

  it('reports the user taking the camera once per gesture, never for its own moves', async () => {
    const onUserGesture = jest.fn();
    const onCameraIdle = jest.fn();
    mapCalls.getCamera.mockResolvedValue({ center: B, altitude: altitudeForZoom(15, B.latitude, SIZE.height), heading: 10, pitch: 0 });
    const { map } = await renderMap({ onUserGesture, onCameraIdle });
    await fireEvent(map, 'mapReady');

    // The map settling right after loading is not the user.
    await fireEvent(map, 'regionChange', REGION, {});
    expect(onUserGesture).not.toHaveBeenCalled();

    // Later, a camera move nobody asked for is the user's (Apple Maps reports no `isGesture`).
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 10_000);
    await fireEvent(map, 'regionChange', REGION, {});
    await fireEvent(map, 'panDrag');
    expect(onUserGesture).toHaveBeenCalledTimes(1);

    await fireEvent(map, 'regionChangeComplete', REGION, {});
    await waitFor(() => expect(onCameraIdle).toHaveBeenCalledTimes(1));
    const camera = onCameraIdle.mock.calls[0][0];
    expect(camera.center).toEqual(B);
    expect(camera.zoom).toBeCloseTo(15, 3);
    expect(camera.heading).toBe(10);

    // A new gesture after the camera came to rest is reported again.
    await fireEvent(map, 'panDrag');
    expect(onUserGesture).toHaveBeenCalledTimes(2);
  });
});
