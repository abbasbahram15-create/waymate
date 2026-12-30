/**
 * Jest double for react-native-maps (tests only, never imported by app code): plain host views that keep every
 * prop <AppMap> passes to the map SDK, and spies for the imperative APIs it calls.
 *   jest.mock('react-native-maps', () => jest.requireActual('./testing/maps-mock'));
 * The spies are shared by every render in a test file: clear them in `beforeEach`.
 *
 * Pressing a polyline replays what the native SDK sends for a tap on a tappable line (react-native-maps 1.29):
 *   - 'android': the map's own press with action `polyline-press`, then the line's press (no action),
 *     which bubbles up to the map's `onPress` unless stopped;
 *   - 'ios-google': the line's press (`polyline-press`, an `id`, no coordinate), which bubbles;
 *   - 'ios-apple': the line's press (`polyline-press` + coordinate), which bubbles, then a plain map press.
 * The default follows the map: Google → Android or iOS Google by `Platform.OS`, otherwise Apple Maps.
 *   fireEvent(polyline, 'press', { sdk: 'android', coordinate })
 *
 * Circles and polylines carry `insertedAt`, a count of overlay mounts in the test file: Apple Maps draws
 * overlays in the order they were added, so sorting by it gives Apple's bottom-to-top order.
 */
import { createContext, use, useImperativeHandle, useState, type ReactNode, type Ref } from 'react';
import { Platform, View, type ViewProps } from 'react-native';

export const PROVIDER_GOOGLE = 'google';

/** Methods <AppMap> calls on the MapView ref. */
export const mapCalls = {
  animateCamera: jest.fn(),
  setCamera: jest.fn(),
  fitToCoordinates: jest.fn(),
  getCamera: jest.fn(),
  pointForCoordinate: jest.fn(),
  coordinateForPoint: jest.fn(),
};

/** Methods <AppMap> calls on Marker refs (the user puck). */
export const markerCalls = {
  setCoordinates: jest.fn(),
  animateMarkerToCoordinate: jest.fn(),
};

export type MockTapSdk = 'android' | 'ios-google' | 'ios-apple';

export interface MockTap {
  sdk?: MockTapSdk;
  /** Where the tap landed. Default: the line's first coordinate. */
  coordinate?: { latitude: number; longitude: number };
}

/** The synthetic event react-native-maps hands to `onPress` handlers. */
export interface MockPressEvent {
  nativeEvent: Record<string, unknown>;
  stopPropagation(): void;
  isPropagationStopped(): boolean;
}

function pressEvent(nativeEvent: Record<string, unknown>): MockPressEvent {
  let stopped = false;
  return {
    nativeEvent,
    stopPropagation: () => {
      stopped = true;
    },
    isPropagationStopped: () => stopped,
  };
}

function callPress(handler: unknown, event: MockPressEvent): void {
  if (typeof handler === 'function') handler(event);
}

interface MapContextValue {
  provider: unknown;
  onPress: unknown;
}

const MapContext = createContext<MapContextValue>({ provider: undefined, onPress: undefined });

type MockProps = ViewProps & Record<string, unknown> & { children?: ReactNode };
type MockPropsWithRef = MockProps & { ref?: Ref<unknown> };

function MapView({ ref, ...props }: MockPropsWithRef) {
  useImperativeHandle(ref, () => mapCalls);
  return (
    <MapContext value={{ provider: props.provider, onPress: props.onPress }}>
      <View {...props} testID="native-map" />
    </MapContext>
  );
}

function Marker({ ref, ...props }: MockPropsWithRef) {
  useImperativeHandle(ref, () => markerCalls);
  return <View {...props} testID={`marker-${String(props.identifier)}`} />;
}

let overlayMounts = 0;

/** When this overlay was added to the map (mounted), counted across the test file. */
function useInsertedAt(): number {
  const [insertedAt] = useState(() => ++overlayMounts);
  return insertedAt;
}

function Polyline(props: MockProps) {
  const map = use(MapContext);
  const insertedAt = useInsertedAt();

  const handlePress = (tap: MockTap = {}) => {
    const sdk = tap.sdk ?? (map.provider === PROVIDER_GOOGLE ? (Platform.OS === 'android' ? 'android' : 'ios-google') : 'ios-apple');
    const first = Array.isArray(props.coordinates) ? (props.coordinates[0] as MockTap['coordinate']) : undefined;
    const coordinate = tap.coordinate ?? first ?? { latitude: 0, longitude: 0 };
    const position = { x: 0, y: 0 };
    // The line's own event bubbles up to the map's `onPress` unless a handler stops it.
    const bubble = (nativeEvent: Record<string, unknown>) => {
      const event = pressEvent(nativeEvent);
      callPress(props.onPress, event);
      if (!event.isPropagationStopped()) callPress(map.onPress, event);
    };
    switch (sdk) {
      case 'android':
        callPress(map.onPress, pressEvent({ action: 'polyline-press', coordinate, position }));
        bubble({ coordinate, position });
        break;
      case 'ios-google':
        bubble({ action: 'polyline-press', id: 'unknown' });
        break;
      case 'ios-apple':
        bubble({ action: 'polyline-press', coordinate });
        callPress(map.onPress, pressEvent({ action: 'press', coordinate, position }));
        break;
    }
  };

  const hostProps = { ...props, onPress: handlePress, insertedAt };
  return <View {...hostProps} testID="polyline" />;
}

function Circle(props: MockProps) {
  const insertedAt = useInsertedAt();
  const hostProps = { ...props, insertedAt };
  return <View {...hostProps} testID="circle" />;
}

export { Circle, Marker, Polyline };
export default MapView;
