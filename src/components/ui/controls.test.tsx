/**
 * Kit controls tell screen readers their state (checked, selected, busy, value), and only where they
 * have one: a plain chip or icon button is not a toggle. Presses change the state. The Back button of
 * `ScreenHeader back` follows the navigation history.
 */
import { Stack } from 'expo-router';
import { renderRouter, screen as routerScreen, testRouter } from 'expo-router/testing-library';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { i18n } from '@/i18n';
import { useSettingsStore } from '@/stores/settings-store';

import { Button } from './button';
import { Chip } from './chip';
import { DialogProvider } from './dialog-provider';
import { IconButton } from './icon-button';
import { usePrompt } from './prompt-sheet';
import { ProgressBar } from './progress-bar';
import { RatingInput } from './rating';
import { ScreenHeader } from './screen-header';
import { SegmentedControl } from './segmented-control';
import { Stepper } from './stepper';
import { SwitchRow } from './switch-row';

beforeEach(async () => {
  useSettingsStore.setState({ language: 'en', digits: 'auto' });
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

describe('SwitchRow', () => {
  it('is one switch that reports its state and flips it', async () => {
    const onValueChange = jest.fn();
    await render(<SwitchRow title="Ride reminders" subtitle="A day before" value onValueChange={onValueChange} />);
    // The platform switch inside is hidden: the row is the only switch screen readers meet.
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    const row = screen.getByRole('switch', { name: 'Ride reminders' });
    expect(row).toBeChecked();
    await fireEvent.press(row);
    expect(onValueChange).toHaveBeenCalledWith(false);
  });

  it('reports off, and ignores presses while disabled', async () => {
    const onValueChange = jest.fn();
    await render(<SwitchRow title="Ghost mode" value={false} onValueChange={onValueChange} disabled />);
    const row = screen.getByRole('switch', { name: 'Ghost mode' });
    expect(row).not.toBeChecked();
    expect(row).toBeDisabled();
    await fireEvent.press(row);
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe('SegmentedControl', () => {
  const options = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'system', label: 'System' },
  ] as const;

  it('marks the selected tab and selects another on press', async () => {
    const onChange = jest.fn();
    await render(<SegmentedControl options={[...options]} value="dark" onChange={onChange} />);
    expect(screen.getByRole('tab', { name: 'Dark' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Light' })).not.toBeSelected();
    expect(screen.getAllByRole('tab', { selected: true })).toHaveLength(1);

    await fireEvent.press(screen.getByRole('tab', { name: 'System' }));
    expect(onChange).toHaveBeenCalledWith('system');
    onChange.mockClear();
    await fireEvent.press(screen.getByRole('tab', { name: 'Dark' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('toggle state', () => {
  it('marks filter chips on or off, and leaves plain chips without a state', async () => {
    await render(
      <>
        <Chip label="Police" selected onPress={jest.fn()} />
        <Chip label="Traffic" selected={false} onPress={jest.fn()} />
        <Chip label="Share" onPress={jest.fn()} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Police' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Traffic' })).not.toBeSelected();
    expect(screen.getByRole('button', { name: 'Share' }).props.accessibilityState?.selected).toBeUndefined();
  });

  it('marks toggle icon buttons, and leaves plain ones without a state', async () => {
    await render(
      <>
        <IconButton icon={{ name: 'layers' }} accessibilityLabel="Traffic layer" selected onPress={jest.fn()} />
        <IconButton icon={{ name: 'close' }} accessibilityLabel="Close" onPress={jest.fn()} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Traffic layer' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Close' }).props.accessibilityState?.selected).toBeUndefined();
  });
});

describe('Button', () => {
  it('is busy and inactive while loading', async () => {
    const onPress = jest.fn();
    await render(<Button title="Book" loading onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Book' });
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is not busy otherwise', async () => {
    await render(<Button title="Book" onPress={jest.fn()} />);
    const button = screen.getByRole('button', { name: 'Book' });
    expect(button).not.toBeBusy();
    expect(button).toBeEnabled();
  });
});

describe('values', () => {
  it('gives a progress bar its percentage', async () => {
    await render(<ProgressBar value={0.42} accessibilityLabel="Upload" />);
    expect(screen.getByRole('progressbar', { name: 'Upload' })).toHaveAccessibilityValue({ min: 0, max: 100, now: 42 });
  });

  it('gives a stepper its value, and steps it with the adjustable actions', async () => {
    const onChange = jest.fn();
    await render(<Stepper label="Seats" value={2} min={1} max={4} onChange={onChange} />);
    const stepper = screen.getByRole('adjustable', { name: 'Seats' });
    expect(stepper).toHaveAccessibilityValue({ min: 1, max: 4, now: 2, text: '2' });
    await fireEvent(stepper, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith(3);
    await fireEvent(stepper, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it('names the rating input once and reads its value as stars', async () => {
    const onChange = jest.fn();
    await render(<RatingInput value={4} onChange={onChange} />);
    const rating = screen.getByRole('adjustable', { name: 'Your rating' });
    expect(rating).toHaveAccessibilityValue({ min: 0, max: 5, now: 4, text: '4 stars' });
    await fireEvent(rating, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenCalledWith(5);
  });
});

describe('prompt choices', () => {
  const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

  function Asker({ onAnswer }: { onAnswer: (answer: string | null) => void }) {
    const prompt = usePrompt();
    return (
      <Pressable onPress={() => void prompt({ title: 'Why cancel?', choices: ['Plans changed', 'Found another ride'], confirmLabel: 'Send' }).then(onAnswer)}>
        <Text>ask</Text>
      </Pressable>
    );
  }

  it('is a radio group with the picked answer checked', async () => {
    const onAnswer = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <DialogProvider>
          <Asker onAnswer={onAnswer} />
        </DialogProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByText('ask'));

    // The group is named for screen readers (on iOS and Android it is a container, not an element).
    expect(screen.getByLabelText('Why cancel?').props.accessibilityRole).toBe('radiogroup');
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => radio.props.accessibilityLabel)).toEqual(['Plans changed', 'Found another ride', 'Other']);
    expect(screen.queryAllByRole('radio', { checked: true })).toHaveLength(0);

    await fireEvent.press(screen.getByRole('radio', { name: 'Found another ride' }));
    expect(screen.getByRole('radio', { name: 'Found another ride' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Plans changed' })).not.toBeChecked();

    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(onAnswer).toHaveBeenCalledWith('Found another ride');
  });
});

describe('ScreenHeader back', () => {
  function Home() {
    return <ScreenHeader title="Home" back />;
  }
  function Details() {
    return <ScreenHeader title="Details" back />;
  }

  it('shows Back only when there is a screen to go back to', async () => {
    await renderRouter(
      {
        _layout: function Layout() {
          return <Stack screenOptions={{ headerShown: false }} />;
        },
        index: Home,
        details: Details,
      },
      { initialUrl: '/' },
    );
    // The first screen has no history behind it.
    expect(routerScreen.queryAllByRole('button', { name: 'Back', includeHiddenElements: true })).toHaveLength(0);

    await testRouter.push('/details');
    // Only the screen in front gets one; the covered first screen stays as it was.
    expect(routerScreen.getAllByRole('button', { name: 'Back', includeHiddenElements: true })).toHaveLength(1);

    await fireEvent.press(routerScreen.getByRole('button', { name: 'Back' }));
    expect(routerScreen).toHavePathname('/');
    expect(routerScreen.queryAllByRole('button', { name: 'Back', includeHiddenElements: true })).toHaveLength(0);
  });
});
