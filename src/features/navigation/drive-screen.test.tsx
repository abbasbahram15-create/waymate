import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { mapCalls } from '@/components/map/testing/maps-mock';
import { DialogProvider, ToastProvider } from '@/components/ui';
import { queryWrapper } from '@/services/queries/testing';
import { ThemeProvider } from '@/theme';

import { DriveScreen } from './drive-screen';
import { fixtureRoute } from './engine/test-route';
import { useNavigationStore } from './navigation-store';

jest.mock('react-native-maps', () => jest.requireActual('@/components/map/testing/maps-mock'));
// An iPhone build with a Google Maps key.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  return { ...actual, __esModule: true, default: { ...actual.default, expoConfig: { extra: { hasGoogleMapsIosKey: true } } } };
});

/** The bottom safe area of an iPhone tab: the tab bar and the home indicator. */
const TAB_BAR = 83;

async function renderDrive() {
  const { wrapper: Wrapper } = queryWrapper();
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: TAB_BAR } }}>
      <ThemeProvider>
        <Wrapper>
          <ToastProvider>
            <DialogProvider>
              <DriveScreen />
            </DialogProvider>
          </ToastProvider>
        </Wrapper>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('DriveScreen', () => {
  it('renders with the default fix and no permission, showing the search bar', async () => {
    await renderDrive();
    expect(await screen.findByTestId('drive-screen')).toBeTruthy();
  });

  it('keeps the map logo above the iPhone tab bar, and leaves a fitted route the same room', async () => {
    await renderDrive();
    await fireEvent(screen.getByTestId('drive-map'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } } });
    const map = screen.getByTestId('native-map');
    expect(map.props.mapPadding.bottom).toBe(TAB_BAR);

    await fireEvent(map, 'mapReady');
    await act(async () => useNavigationStore.getState().setRoutes([fixtureRoute()]));
    // Google adds both paddings: together they are the room the preview card and the tab bar take.
    const { edgePadding } = mapCalls.fitToCoordinates.mock.calls[0][1];
    expect(edgePadding.bottom + map.props.mapPadding.bottom).toBe(420);
  });
});
