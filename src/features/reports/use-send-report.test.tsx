import { act, renderHook } from '@testing-library/react-native';

import { useSendReport } from './use-send-report';

const mockShow = jest.fn();
const mockRemove = jest.fn();
const mockCreate = jest.fn();

jest.mock('@/components/ui', () => ({ useToast: () => ({ show: mockShow, hide: jest.fn() }) }));
jest.mock('@/services/queries', () => ({
  useCreateReport: () => ({ mutateAsync: mockCreate, isPending: false }),
  useRemoveReport: () => ({ mutate: mockRemove }),
}));
jest.mock('@/utils/haptics', () => ({ haptic: jest.fn() }));

const input = { type: 'traffic', location: { latitude: 33.3, longitude: 44.4 } } as const;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockCreate.mockResolvedValue({ id: 'r1' });
});
afterEach(() => jest.useRealTimers());

async function sendAndGetUndo() {
  const hook = await renderHook(() => useSendReport());
  await act(async () => {
    await hook.result.current.send(input);
  });
  const options = mockShow.mock.calls[0][0] as { durationMs: number; action: { onPress: () => void } };
  return options;
}

describe('useSendReport', () => {
  it('shows the sent toast with Undo for 4 seconds', async () => {
    const options = await sendAndGetUndo();
    expect(options.durationMs).toBe(4000);
    expect(options.action).toBeDefined();
  });

  it('removes the report when Undo is pressed at 3 s', async () => {
    const options = await sendAndGetUndo();
    jest.advanceTimersByTime(3000);
    options.action.onPress();
    expect(mockRemove).toHaveBeenCalledWith('r1', expect.anything());
  });

  it('does nothing when Undo is pressed at 5 s', async () => {
    const options = await sendAndGetUndo();
    jest.advanceTimersByTime(5000);
    options.action.onPress();
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('shows the wait toast when rate limited', async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error('x'), { code: 'rate_limited' }));
    const hook = await renderHook(() => useSendReport());
    let ok = true;
    await act(async () => {
      ok = await hook.result.current.send(input);
    });
    expect(ok).toBe(false);
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({ message: 'toast.rateLimited', tone: 'warning' }));
  });
});
