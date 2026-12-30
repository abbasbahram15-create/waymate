import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from '@/theme';

import { ReportSheet } from './report-sheet';

const mockSend = jest.fn().mockResolvedValue(true);
jest.mock('./use-send-report', () => ({ useSendReport: () => ({ send: mockSend, sending: false }) }));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const where = { latitude: 33.31, longitude: 44.36 };

async function open(moving: boolean, onClose = jest.fn()) {
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider>
        <ReportSheet visible onClose={onClose} location={where} heading={90} moving={moving} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  return onClose;
}

beforeEach(() => mockSend.mockClear());

describe('ReportSheet', () => {
  it('offers the enabled types and sends with two taps: tile, then Send', async () => {
    const onClose = await open(false);
    await fireEvent.press(await screen.findByTestId('report-tile-police'));
    await fireEvent.press(screen.getByTestId('report-send'));
    expect(mockSend).toHaveBeenCalledWith({ type: 'police', subtype: undefined, location: where, heading: 90, note: undefined });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows subtype chips for the chosen type', async () => {
    await open(false);
    await fireEvent.press(await screen.findByTestId('report-tile-hazard'));
    expect(screen.getByTestId('report-subtype-hazard_pothole')).toBeTruthy();
    expect(screen.getByTestId('report-subtype-hazard_construction')).toBeTruthy();
  });

  it('shows the note field when stopped', async () => {
    await open(false);
    await fireEvent.press(await screen.findByTestId('report-tile-traffic'));
    expect(screen.getByTestId('report-note')).toBeTruthy();
  });

  it('does not render the note field when moving', async () => {
    await open(true);
    await fireEvent.press(await screen.findByTestId('report-tile-traffic'));
    expect(screen.queryByTestId('report-note')).toBeNull();
  });
});
