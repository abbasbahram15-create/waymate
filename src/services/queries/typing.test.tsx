/** "Typing…" indicators: fed by realtime events, and they switch themselves off if "stopped" is lost. */
import { act, renderHook } from '@testing-library/react-native';

import { TYPING_TTL_MS, useTypingStore, useTypingUsers } from './typing';

const typing = () => useTypingStore.getState();

beforeEach(() => jest.useFakeTimers());

afterEach(() => {
  typing().clear();
  jest.useRealTimers();
});

describe('useTypingStore', () => {
  it('lists the people typing in a chat in the order they started, once each', () => {
    typing().setTyping('t1', 'u1', true);
    typing().setTyping('t1', 'u2', true);
    typing().setTyping('t1', 'u1', true);
    typing().setTyping('t2', 'u3', true);
    expect(typing().byThread).toEqual({ t1: ['u1', 'u2'], t2: ['u3'] });

    typing().setTyping('t1', 'u1', false);
    typing().setTyping('t2', 'u3', false);
    expect(typing().byThread).toEqual({ t1: ['u2'] });
  });

  it('turns an indicator off by itself when no update comes, unless refreshed', () => {
    typing().setTyping('t1', 'u1', true);
    typing().setTyping('t1', 'u2', true);
    jest.advanceTimersByTime(TYPING_TTL_MS - 1000);
    typing().setTyping('t1', 'u2', true);

    jest.advanceTimersByTime(1000);
    expect(typing().byThread.t1).toEqual(['u2']);

    jest.advanceTimersByTime(TYPING_TTL_MS);
    expect(typing().byThread).toEqual({});
  });

  it('clear() forgets everyone and cancels the timers', () => {
    typing().setTyping('t1', 'u1', true);
    typing().clear();
    expect(typing().byThread).toEqual({});
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('useTypingUsers', () => {
  it("follows one chat's typists and gives the same empty list when nobody types", async () => {
    const hook = await renderHook(({ id }: { id: string | null }) => useTypingUsers(id), { initialProps: { id: 't1' } });
    const empty = hook.result.current;
    expect(empty).toEqual([]);

    await act(async () => typing().setTyping('t1', 'u1', true));
    expect(hook.result.current).toEqual(['u1']);
    await act(async () => typing().setTyping('t1', 'u1', false));
    expect(hook.result.current).toBe(empty);

    await hook.rerender({ id: null });
    expect(hook.result.current).toBe(empty);
    await hook.unmount();
  });
});
