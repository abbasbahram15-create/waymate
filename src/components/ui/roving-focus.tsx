import { useEffect, useRef, useState } from 'react';
import { Pressable, type HostInstance, type PressableProps } from 'react-native';

/**
 * Keyboard focus for a group with one roving Tab stop (tabs, radio buttons): when the arrow keys pick
 * another option, `moveFocus(i)` sends the focus to option i, which is rendered as a `RovingPressable`
 * with `focusRequest={focusRequestFor(i)}`.
 */
export function useRovingFocus() {
  const [request, setRequest] = useState({ index: -1, count: 0 });
  return {
    moveFocus(index: number) {
      setRequest((previous) => ({ index, count: previous.count + 1 }));
    },
    focusRequestFor(index: number): number {
      return request.index === index ? request.count : 0;
    },
  };
}

/** A Pressable that takes the keyboard focus each time `focusRequest` changes to a new number above 0. */
export function RovingPressable({ focusRequest, ...props }: PressableProps & { focusRequest: number }) {
  const ref = useRef<HostInstance>(null);
  useEffect(() => {
    if (focusRequest > 0) ref.current?.focus();
  }, [focusRequest]);
  return <Pressable ref={ref} {...props} />;
}
