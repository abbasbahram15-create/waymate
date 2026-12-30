/**
 * <MapPin>: the touch area reaches the minimum target size while the tip stays on the coordinate (bottom
 * centre, `MAP_PIN_ANCHOR`), and numeric badges use the app's digits.
 */
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { useSettingsStore } from '@/stores/settings-store';
import { layout, reportColors } from '@/theme/tokens';

import { MAP_PIN_SIZES, MapPin, mapPinLayout, type MapPinSize } from './map-pin';

const SIZES = Object.keys(MAP_PIN_SIZES) as MapPinSize[];
const ICON = { set: 'mci', name: 'police-badge' } as const;

const initialSettings = useSettingsStore.getState();

/** The pin is decoration for screen readers (the marker carries the label), so its texts are hidden ones. */
const shown = (text: string) => screen.queryByText(text, { includeHiddenElements: true });

afterEach(() => {
  useSettingsStore.setState({ language: initialSettings.language, digits: initialSettings.digits });
});

describe('mapPinLayout', () => {
  it.each(SIZES.flatMap((size) => [false, true].map((selected) => [size, selected] as const)))(
    'gives a %s pin (selected: %s) at least the minimum touch area, tip at the bottom centre',
    (size, selected) => {
      for (const minTouch of [layout.minTouch, layout.navTouch]) {
        const box = mapPinLayout(size, selected, minTouch);
        expect(box.width).toBeGreaterThanOrEqual(minTouch);
        expect(box.height).toBeGreaterThanOrEqual(minTouch);
        // The pin is drawn centred horizontally and flush with the bottom edge.
        expect(box.padX * 2 + box.pinWidth).toBe(box.width);
        expect(box.padTop + box.pinHeight).toBe(box.height);
      }
    },
  );

  it('keeps the room the badge and halo need on large pins', () => {
    const box = mapPinLayout('lg', false);
    expect(box.pinWidth).toBe(MAP_PIN_SIZES.lg);
    expect(box.padX).toBe(Math.round(MAP_PIN_SIZES.lg * 0.34));
    expect(box.padTop).toBe(Math.round(MAP_PIN_SIZES.lg * 0.26));
  });

  it('grows only as much as needed for navigation targets', () => {
    expect(mapPinLayout('md', false, layout.navTouch)).toMatchObject({ width: 60, height: 56 });
    expect(mapPinLayout('sm', false)).toMatchObject({ width: 48, height: 48 });
  });
});

describe('MapPin', () => {
  it('renders in its layout box', async () => {
    const result = await render(<MapPin icon={ICON} color={reportColors.police} size="sm" minTouchSize={layout.navTouch} />);
    const root = result.toJSON();
    if (!root || Array.isArray(root)) throw new Error('expected one root view');
    const style = StyleSheet.flatten(root.props.style);
    const box = mapPinLayout('sm', false, layout.navTouch);
    expect([style.width, style.height]).toEqual([box.width, box.height]);
  });

  it('shows numeric badges with the app digits, capped at 99+', async () => {
    useSettingsStore.setState({ language: 'ar', digits: 'auto' });
    const { rerender } = await render(<MapPin icon={ICON} color={reportColors.police} badge={7} />);
    expect(shown('٧')).not.toBeNull();
    await rerender(<MapPin icon={ICON} color={reportColors.police} badge={120} />);
    expect(shown('٩٩+')).not.toBeNull();

    useSettingsStore.setState({ language: 'ckb', digits: 'latn' });
    await rerender(<MapPin icon={ICON} color={reportColors.police} badge={12} />);
    expect(shown('12')).not.toBeNull();

    useSettingsStore.setState({ language: 'en', digits: 'auto' });
    await rerender(<MapPin icon={ICON} color={reportColors.police} badge={100} />);
    expect(shown('99+')).not.toBeNull();
  });

  it('shows text badges as given and hides empty ones', async () => {
    useSettingsStore.setState({ language: 'ar', digits: 'auto' });
    const { rerender } = await render(<MapPin icon={ICON} color={reportColors.police} badge="٣" />);
    expect(shown('٣')).not.toBeNull();
    await rerender(<MapPin icon={ICON} color={reportColors.police} badge="" />);
    expect(shown('٣')).toBeNull();
  });
});
