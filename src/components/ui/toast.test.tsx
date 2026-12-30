/**
 * Toasts: on iOS drawn in a window overlay (above native modals) that exists only while a toast is up;
 * a plain layer on Android and web; the action reachable by screen readers and kept on screen long
 * enough to use with one; the message (and the action's name) announced on native.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { i18n } from '@/i18n';
import { ThemeProvider } from '@/theme';

import { SCREEN_READER_ACTION_MS, ToastProvider, useToast, type ToastOptions } from './toast';

const mockOverlay = { mounts: 0 };
jest.mock('react-native-screens', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockFullWindowOverlay(props: { children: ReactNode; unstable_accessibilityContainerViewIsModal?: boolean }) {
    React.useEffect(() => {
      mockOverlay.mounts += 1;
    }, []);
    return React.createElement(View, { testID: 'full-window-overlay', ...props });
  }
  return { ...jest.requireActual('react-native-screens'), FullWindowOverlay: MockFullWindowOverlay };
});

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

function Controls({ options }: { options: ToastOptions[] }) {
  const toast = useToast();
  return (
    <>
      {options.map((option, index) => (
        <Pressable key={option.message} onPress={() => toast.show(option)}>
          <Text>{`show ${index + 1}`}</Text>
        </Pressable>
      ))}
      <Pressable onPress={() => toast.hide()}>
        <Text>hide</Text>
      </Pressable>
    </>
  );
}

async function renderToasts(...options: ToastOptions[]) {
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider>
        <ToastProvider>
          <Controls options={options} />
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

async function show(index = 1) {
  await fireEvent.press(screen.getByText(`show ${index}`));
}

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

type Host = ReturnType<typeof screen.getByText>;

/** The nearest ancestor that is one accessibility element (it would hide everything inside it). */
function accessibleAncestor(element: Host): Host | null {
  for (let node = element.parent; node; node = node.parent) {
    if (node.props.accessible === true) return node;
  }
  return null;
}

const announce = jest.mocked(AccessibilityInfo.announceForAccessibility);
const screenReaderOn = jest.mocked(AccessibilityInfo.isScreenReaderEnabled);
const REPORT_SENT: ToastOptions = { message: 'Report sent', tone: 'success' };

beforeEach(async () => {
  jest.useFakeTimers();
  mockOverlay.mounts = 0;
  announce.mockClear();
  screenReaderOn.mockResolvedValue(false);
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ToastProvider on iOS', () => {
  it('draws the toast in a window overlay that exists only while a toast is up', async () => {
    await renderToasts(REPORT_SENT);
    expect(screen.queryByTestId('full-window-overlay')).toBeNull();

    await show();
    const overlay = screen.getByTestId('full-window-overlay');
    // Not modal for VoiceOver: the rest of the screen stays reachable.
    expect(overlay.props.unstable_accessibilityContainerViewIsModal).toBe(false);
    expect(screen.getByRole('alert', { name: 'Report sent' })).toBeTruthy();

    await wait(3000);
    expect(screen.queryByText('Report sent')).toBeNull();
    // The overlay stays for the exit animation, then goes.
    expect(screen.getByTestId('full-window-overlay')).toBeTruthy();
    await wait(400);
    expect(screen.queryByTestId('full-window-overlay')).toBeNull();
  });

  it('mounts a new overlay for each toast, so it lands above any modal opened since', async () => {
    await renderToasts(REPORT_SENT, { message: 'Saved' });
    await show(1);
    expect(mockOverlay.mounts).toBe(1);
    await show(2);
    expect(mockOverlay.mounts).toBe(2);
    expect(screen.queryByText('Report sent')).toBeNull();
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('announces the message, with the action when there is one', async () => {
    await renderToasts(REPORT_SENT, { message: 'Report deleted', action: { label: 'Undo', onPress: jest.fn() } });
    await show(1);
    expect(announce).toHaveBeenLastCalledWith('Report sent');
    await show(2);
    expect(announce).toHaveBeenLastCalledWith('Report deleted. Action available: Undo');
  });

  it('closes on hide()', async () => {
    await renderToasts(REPORT_SENT);
    await show();
    await fireEvent.press(screen.getByText('hide'));
    expect(screen.queryByText('Report sent')).toBeNull();
  });
});

describe('ToastProvider on Android and web', () => {
  it('uses a plain layer above the app on Android', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      await renderToasts(REPORT_SENT);
      await show();
      expect(screen.getByRole('alert', { name: 'Report sent' })).toBeTruthy();
      expect(screen.queryByTestId('full-window-overlay')).toBeNull();
      expect(announce).toHaveBeenCalledWith('Report sent');
    } finally {
      os.restore();
    }
  });

  it('on web, is not a tab stop of its own and leaves announcing to the alert role', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      await renderToasts(REPORT_SENT);
      await show();
      const toast = screen.getByRole('alert', { name: 'Report sent' });
      expect(toast.props.tabIndex).toBe(-1);
      expect(screen.queryByTestId('full-window-overlay')).toBeNull();
      expect(announce).not.toHaveBeenCalled();
    } finally {
      os.restore();
    }
  });
});

describe('toast actions', () => {
  const undo = jest.fn();
  const DELETED: ToastOptions = { message: 'Report deleted', action: { label: 'Undo', onPress: undo } };

  beforeEach(() => undo.mockClear());

  it('keeps the message and the action as separate elements, so screen readers reach the action', async () => {
    await renderToasts(DELETED);
    await show();
    const action = screen.getByRole('button', { name: 'Undo' });
    expect(accessibleAncestor(action)).toBeNull();
    const message = screen.getByRole('alert');
    expect(message).toHaveTextContent('Report deleted');
    expect(accessibleAncestor(message)).toBeNull();

    await fireEvent.press(action);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Report deleted')).toBeNull();
  });

  it('a toast without an action is one element that a tap dismisses', async () => {
    await renderToasts(REPORT_SENT);
    await show();
    const toast = screen.getByRole('alert', { name: 'Report sent' });
    expect(toast.props.accessible).toBe(true);
    await fireEvent.press(toast);
    expect(screen.queryByText('Report sent')).toBeNull();
  });

  it('leaves after 5 s without a screen reader', async () => {
    await renderToasts(DELETED);
    await show();
    await wait(4999);
    expect(screen.getByText('Report deleted')).toBeTruthy();
    await wait(1);
    expect(screen.queryByText('Report deleted')).toBeNull();
  });

  it('stays at least 10 s while a screen reader is on', async () => {
    screenReaderOn.mockResolvedValue(true);
    await renderToasts({ ...DELETED, durationMs: 4000 }, { message: 'Report sent', durationMs: 4000 });
    await wait(0);

    await show(1);
    await wait(SCREEN_READER_ACTION_MS - 1);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    await wait(1);
    expect(screen.queryByText('Report deleted')).toBeNull();

    // Without an action there is nothing to reach: the usual time applies.
    await show(2);
    await wait(4000);
    expect(screen.queryByText('Report sent')).toBeNull();
  });

  it('follows the screen reader being turned on while the app runs', async () => {
    const listeners: ((enabled: boolean) => void)[] = [];
    const subscribe = jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
      event: string,
      handler: (enabled: boolean) => void,
    ) => {
      if (event === 'screenReaderChanged') listeners.push(handler);
      return { remove: jest.fn() };
    }) as typeof AccessibilityInfo.addEventListener);
    try {
      await renderToasts(DELETED);
      await act(async () => {
        for (const listener of listeners) listener(true);
      });
      await show();
      await wait(9000);
      expect(screen.getByText('Report deleted')).toBeTruthy();
      await wait(1000);
      expect(screen.queryByText('Report deleted')).toBeNull();
    } finally {
      subscribe.mockRestore();
    }
  });
});
