import { act, render } from '@testing-library/react-native';

import { useSettingsStore } from '@/stores/settings-store';
import { ThemeProvider } from '@/theme';

import type { ManeuverIconName } from '../engine/maneuvers';
import { ManeuverIcon } from './maneuver-icon';

const NAMES: ManeuverIconName[] = [
  'depart', 'straight', 'turn-slight-left', 'turn-left', 'turn-sharp-left', 'turn-slight-right', 'turn-right', 'turn-sharp-right',
  'uturn', 'roundabout', 'merge-left', 'merge-right', 'fork-left', 'fork-right', 'ramp-left', 'ramp-right', 'arrive',
];

describe('ManeuverIcon', () => {
  it.each(NAMES)('%s renders and is never mirrored in right-to-left', async (name) => {
    const { toJSON } = await render(
      <ThemeProvider>
        <ManeuverIcon icon={name} exit={2} />
      </ThemeProvider>,
    );
    const json = JSON.stringify(toJSON());
    expect(json).not.toContain('scaleX');
    expect(json).not.toMatch(/"transform":\[\{"scale[^}]*-1/);
  });

  it('draws the same shape in Arabic as in English', async () => {
    const english = await render(<ThemeProvider><ManeuverIcon icon="turn-left" /></ThemeProvider>);
    const a = JSON.stringify(english.toJSON());
    await english.unmount();
    await act(async () => useSettingsStore.setState({ language: 'ar' }));
    const arabic = await render(<ThemeProvider><ManeuverIcon icon="turn-left" /></ThemeProvider>);
    expect(JSON.stringify(arabic.toJSON())).toBe(a);
    await arabic.unmount();
    useSettingsStore.setState({ language: null });
  });
});
