import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from '@/theme';
import type { HazardReport } from '@/services/types';

import { AlertsAheadBanner } from './alerts-ahead-banner';
import { StillTherePrompt } from './still-there-prompt';

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactElement) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <ThemeProvider>{node}</ThemeProvider>
  </SafeAreaProvider>
);
const report = (type: HazardReport['type'], id = type): HazardReport =>
  ({
    id,
    type,
    location: { latitude: 33.3, longitude: 44.4 },
    createdAt: '2026-12-14T10:00:00.000Z',
    expiresAt: '2026-12-14T11:00:00.000Z',
    reporter: { id: 'x', alias: 'A', reputation: 0, avatarColor: '#000' },
    stillThereCount: 0,
    notThereCount: 0,
    thanksCount: 0,
  }) as HazardReport;

describe('AlertsAheadBanner', () => {
  it('shows the nearest report and renders nothing for an empty list', async () => {
    const { rerender } = await render(wrap(<AlertsAheadBanner items={[{ report: report('police'), distanceM: 800 }, { report: report('traffic'), distanceM: 1200 }]} />));
    expect(screen.getByTestId('alerts-ahead-banner')).toBeTruthy();
    await rerender(wrap(<AlertsAheadBanner items={[]} />));
    expect(screen.queryByTestId('alerts-ahead-banner')).toBeNull();
  });
});

describe('StillTherePrompt', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('answers with the vote', async () => {
    const onAnswer = jest.fn();
    const r = report('traffic');
    await render(wrap(<StillTherePrompt report={r} onAnswer={onAnswer} />));
    await fireEvent.press(screen.getByTestId('still-there-yes'));
    expect(onAnswer).toHaveBeenCalledWith('still_there', r);
    expect(screen.queryByTestId('still-there-prompt')).toBeNull();
  });

  it('closes itself after 8 seconds without answering', async () => {
    const onAnswer = jest.fn();
    await render(wrap(<StillTherePrompt report={report('traffic')} onAnswer={onAnswer} />));
    expect(screen.getByTestId('still-there-prompt')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(8100);
    });
    expect(screen.queryByTestId('still-there-prompt')).toBeNull();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
