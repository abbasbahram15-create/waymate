/**
 * Native <AppMap> on Google Maps (Android, or iOS with a Google key), rendered against a react-native-maps
 * double: the Axiaway style per colour scheme, zoom cameras, native anchors and rotation, the marker
 * bitmap refresh window, Google's own gesture flag, and fitting on top of the map padding.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createRef } from 'react';
import { View } from 'react-native';

import { palette } from '@/theme/tokens';

import { AppMap } from './app-map';
import { boundsOf } from './geometry';
import { googleMapStyles } from './google-styles';
import { DEFAULT_CAMERA_ANIMATION_MS, DEFAULT_MARKER_ANCHOR, PUCK_Z_INDEX, SINGLE_POINT_ZOOM } from './shared';
import { mapCalls } from './testing/maps-mock';
import type { AppMapHandle, AppMapProps } from './types';
import { centerForBounds } from './zoom';

jest.mock('react-native-maps', () => jest.requireActual('./testing/maps-mock'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { hasGoogleMapsIosKey: true } } } }));

const A = { latitude: 36.1911, longitude: 44.0092 };
const B = { latitude: 36.1913, longitude: 44.0094 };
const C = { latitude: 36.2, longitude: 44.02 };
const CAMERA = { center: A, zoom: 14 };
const SIZE = { width: 390, height: 800 };
const REGION = { ...A, latitudeDelta: 0.01, longitudeDelta: 0.01 };

function mapElement(props: Partial<AppMapProps> = {}, ref?: React.Ref<AppMapHandle>) {
  return <AppMap ref={ref} testID="map" initialCamera={CAMERA} colorScheme="light" {...props} />;
}

async function renderMap(props: Partial<AppMapProps> = {}, ref?: React.Ref<AppMapHandle>) {
  const result = await render(mapElement(props, ref));
  await fireEvent(screen.getByTestId('map'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, ...SIZE } } });
  return { ...result, map: screen.getByTestId('native-map') };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AppMap on Google Maps', () => {
  it('uses the Axiaway style for the colour scheme and a zoom camera', async () => {
    const { map, rerender } = await renderMap();
    expect(map.props.provider).toBe('google');
    expect(map.props.mapType).toBe('standard');
    expect(map.props.customMapStyle).toBe(googleMapStyles.light);
    expect(map.props.initialCamera).toEqual({ center: A, zoom: 14, heading: 0, pitch: 0 });

    await rerender(mapElement({ colorScheme: 'dark' }));
    expect(screen.getByTestId('native-map').props.customMapStyle).toBe(googleMapStyles.dark);
  });

  it('gives overlays native z-indexes: circles, then each casing just under its line', async () => {
    const onRoutePress = jest.fn();
    await renderMap({
      circles: [{ id: 'area', center: A, radiusM: 300, fillColor: palette.light.primarySoft, zIndex: 1 }],
      polylines: [
        { id: 'route', coordinates: [A, B], color: palette.light.primary, width: 7, outlineColor: palette.light.routeCasing, zIndex: 2 },
        { id: 'alternative', coordinates: [A, C], color: palette.light.routeAlternative, width: 4, dashed: true, zIndex: 1, onPress: onRoutePress },
      ],
    });
    expect(screen.getByTestId('circle').props.zIndex).toBe(3);
    const [alternative, casing, route] = screen.getAllByTestId('polyline');
    expect([alternative.props.zIndex, casing.props.zIndex, route.props.zIndex]).toEqual([5, 7, 8]);
    expect(alternative.props.lineDashPattern).toEqual([8, 6]);
    expect(route.props.lineDashPattern).toBeUndefined();
    expect(alternative.props.tappable).toBe(true);
    expect(route.props.tappable).toBe(false);
    await fireEvent(alternative, 'press');
    expect(onRoutePress).toHaveBeenCalledTimes(1);
  });

  it.each(['android', 'ios-google'] as const)('counts a tap on a route as a route press only (%s)', async (sdk) => {
    const onRoutePress = jest.fn();
    const onMapPress = jest.fn();
    const { map } = await renderMap({
      onPress: onMapPress,
      polylines: [
        { id: 'alternative', coordinates: [A, C], color: palette.light.routeAlternative, width: 6, outlineColor: palette.light.routeCasing, onPress: onRoutePress },
      ],
    });
    const [casing, line] = screen.getAllByTestId('polyline');
    await fireEvent(line, 'press', { sdk, coordinate: B });
    await fireEvent(casing, 'press', { sdk, coordinate: B });
    expect(onRoutePress).toHaveBeenCalledTimes(2);
    expect(onMapPress).not.toHaveBeenCalled();

    // Presses that are not plain map taps, or carry no coordinate, are never map presses.
    await fireEvent(map, 'press', { nativeEvent: { action: 'polyline-press', id: 'unknown' } });
    await fireEvent(map, 'press', { nativeEvent: { action: 'press' } });
    expect(onMapPress).not.toHaveBeenCalled();

    // A plain map tap a moment later is one.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await fireEvent(map, 'press', { nativeEvent: { action: 'press', coordinate: C, position: { x: 10, y: 20 } } });
    expect(onMapPress).toHaveBeenCalledTimes(1);
    expect(onMapPress).toHaveBeenCalledWith(C);
  });

  it('passes anchors and rotation to Google, which turns rotated markers with the map', async () => {
    const ref = createRef<AppMapHandle>();
    const { map } = await renderMap(
      {
        markers: [
          { id: 'pin', coordinate: A, anchor: { x: 0.5, y: 1 }, render: () => <View testID="pin-content" /> },
          { id: 'car', coordinate: B, rotation: 90, render: () => <View testID="car-content" /> },
        ],
      },
      ref,
    );
    const pin = screen.getByTestId('marker-pin');
    expect(pin.props.anchor).toEqual({ x: 0.5, y: 1 });
    expect(pin.props.centerOffset).toBeUndefined();
    expect(pin.props.flat).toBe(false);
    const car = screen.getByTestId('marker-car');
    expect(car.props.anchor).toEqual(DEFAULT_MARKER_ANCHOR);
    expect(car.props.rotation).toBe(90);
    expect(car.props.flat).toBe(true);

    await fireEvent(map, 'mapReady');
    await act(async () => ref.current?.animateCamera({ heading: 30 }, { durationMs: 0 }));
    expect(screen.getByTestId('marker-car').props.rotation).toBe(90);
    expect(screen.getByTestId('car-content').parent?.props.style).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ transform: expect.anything() })]),
    );
  });

  it('re-captures marker bitmaps only for a moment after their content version changes', async () => {
    jest.useFakeTimers();
    const marker = (version: number) => ({ id: 'pin', coordinate: A, version, render: () => <View /> });
    const { rerender } = await renderMap({ markers: [marker(1)] });
    expect(screen.getByTestId('marker-pin').props.tracksViewChanges).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByTestId('marker-pin').props.tracksViewChanges).toBe(false);

    await rerender(mapElement({ markers: [marker(2)] }));
    expect(screen.getByTestId('marker-pin').props.tracksViewChanges).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByTestId('marker-pin').props.tracksViewChanges).toBe(false);
  });

  it('turns the puck natively and shows the accuracy halo only when not navigating', async () => {
    const { rerender } = await renderMap({ userLocation: { coordinate: A, heading: 45, accuracyM: 40 } });
    const puck = screen.getByTestId('marker-wm-user-puck');
    expect(puck.props.rotation).toBe(45);
    expect(puck.props.flat).toBe(true);
    expect(puck.props.anchor).toEqual(DEFAULT_MARKER_ANCHOR);
    const halo = screen.getByTestId('circle');
    expect(halo.props.radius).toBe(40);
    expect(halo.props.zIndex).toBe(PUCK_Z_INDEX);

    await rerender(mapElement({ userLocation: { coordinate: A, heading: 45, accuracyM: 40, mode: 'navigating' } }));
    expect(screen.queryByTestId('circle')).toBeNull();
    // Flat in every mode, with or without a heading (as on the web).
    expect(screen.getByTestId('marker-wm-user-puck').props.flat).toBe(true);
    await rerender(mapElement({ userLocation: { coordinate: A, accuracyM: 40 } }));
    expect(screen.getByTestId('marker-wm-user-puck').props.flat).toBe(true);
    expect(screen.getByTestId('marker-wm-user-puck').props.rotation).toBeUndefined();
  });

  it('sends zoom cameras, and fits with only the extra padding (Google adds mapPadding itself)', async () => {
    const ref = createRef<AppMapHandle>();
    const { map } = await renderMap({ mapPadding: { top: 100, bottom: 120 } }, ref);
    expect(map.props.mapPadding).toEqual({ top: 100, right: 0, bottom: 120, left: 0 });
    await fireEvent(map, 'mapReady');

    await act(async () => ref.current?.animateCamera({ center: B, zoom: 16 }, { durationMs: 800 }));
    expect(mapCalls.animateCamera).toHaveBeenLastCalledWith({ center: B, zoom: 16, heading: 0, pitch: 0 }, { duration: 800 });

    await act(async () => ref.current?.fitToCoordinates([A, C], { padding: { top: 10, right: 20, bottom: 10, left: 20 } }));
    expect(mapCalls.fitToCoordinates).toHaveBeenCalledWith([A, C], {
      edgePadding: { top: 10, right: 20, bottom: 10, left: 20 },
      animated: true,
    });

    // A single point is centred at a street-level zoom instead of being fitted.
    await act(async () => ref.current?.fitToCoordinates([C]));
    expect(mapCalls.fitToCoordinates).toHaveBeenCalledTimes(1);
    expect(mapCalls.animateCamera).toHaveBeenLastCalledWith(
      { center: C, zoom: SINGLE_POINT_ZOOM, heading: 0, pitch: 0 },
      { duration: DEFAULT_CAMERA_ANIMATION_MS },
    );

    // ...in the middle of what the extra padding leaves: 60 pt more at the top puts it 30 pt lower.
    await act(async () => ref.current?.fitToCoordinates([C], { padding: { top: 60 } }));
    const center = centerForBounds(boundsOf([C]), SINGLE_POINT_ZOOM, { x: 0, y: 30 });
    expect(center.latitude).toBeGreaterThan(C.latitude);
    expect(mapCalls.animateCamera).toHaveBeenLastCalledWith(
      { center, zoom: SINGLE_POINT_ZOOM, heading: 0, pitch: 0 },
      { duration: DEFAULT_CAMERA_ANIMATION_MS },
    );

    // Google Maps centres the camera inside mapPadding itself: nothing to measure.
    expect(mapCalls.pointForCoordinate).not.toHaveBeenCalled();
  });

  it("trusts Google's gesture flag: only user moves count, once per gesture", async () => {
    const onUserGesture = jest.fn();
    const onCameraIdle = jest.fn();
    mapCalls.getCamera.mockResolvedValue({ center: B, zoom: 15.5, heading: 10, pitch: 30 });
    const { map } = await renderMap({ onUserGesture, onCameraIdle });
    await fireEvent(map, 'mapReady');

    // Long after loading, a move without the flag is still ours (e.g. follow mode).
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);
    await fireEvent(map, 'regionChange', REGION, { isGesture: false });
    expect(onUserGesture).not.toHaveBeenCalled();

    await fireEvent(map, 'regionChange', REGION, { isGesture: true });
    await fireEvent(map, 'regionChange', REGION, { isGesture: true });
    expect(onUserGesture).toHaveBeenCalledTimes(1);

    await fireEvent(map, 'regionChangeComplete', REGION, { isGesture: true });
    await waitFor(() => expect(onCameraIdle).toHaveBeenCalledWith({ center: B, zoom: 15.5, heading: 10, pitch: 30 }));
    await fireEvent(map, 'regionChange', REGION, { isGesture: true });
    expect(onUserGesture).toHaveBeenCalledTimes(2);
  });
});
