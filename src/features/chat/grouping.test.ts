import type { ChatMessage } from '@/services/types';

import { groupMessages } from './grouping';

const T0 = Date.parse('2026-12-14T07:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

function msg(id: string, senderId: string, createdAt: string, kind: ChatMessage['kind'] = 'text'): ChatMessage {
  return { id, threadId: 't', senderId, kind, text: id, createdAt, status: 'read' };
}

function messages(items: ReturnType<typeof groupMessages>) {
  return items.flatMap((i) => (i.type === 'message' ? [i] : []));
}

describe('groupMessages', () => {
  it('groups three messages by A within 4 minutes, then B', () => {
    const items = groupMessages([msg('a1', 'A', at(0)), msg('a2', 'A', at(2)), msg('a3', 'A', at(4)), msg('b1', 'B', at(5))], 'A');
    const m = messages(items);
    expect(items[0]).toEqual({ type: 'day', date: '2026-12-14' });
    expect(m.map((x) => [x.isFirstInGroup, x.isLastInGroup])).toEqual([
      [true, false],
      [false, false],
      [false, true],
      [true, true],
    ]);
    expect(m.map((x) => x.isMine)).toEqual([true, true, true, false]);
  });

  it('starts a new group after more than 5 minutes', () => {
    const m = messages(groupMessages([msg('a1', 'A', at(0)), msg('a2', 'A', at(6))], 'B'));
    expect(m.map((x) => [x.isFirstInGroup, x.isLastInGroup])).toEqual([
      [true, true],
      [true, true],
    ]);
  });

  it('adds a day separator per Baghdad date (UTC+3), not per UTC date', () => {
    // 20:50 UTC is 23:50 in Baghdad on the 14th; 21:10 UTC is 00:10 on the 15th.
    const items = groupMessages(
      [msg('a', 'A', '2026-12-14T20:50:00Z'), msg('b', 'A', '2026-12-14T21:10:00Z'), msg('c', 'A', '2026-12-14T21:12:00Z')],
      'A',
    );
    expect(items.filter((i) => i.type === 'day').map((i) => (i.type === 'day' ? i.date : ''))).toEqual(['2026-12-14', '2026-12-15']);
    const m = messages(items);
    // Same sender 20 minutes apart across midnight: separate groups.
    expect(m[0].isLastInGroup).toBe(true);
    expect(m[1].isFirstInGroup).toBe(true);
    expect(m[1].isLastInGroup).toBe(false);
  });

  it('never groups system messages', () => {
    const m = messages(groupMessages([msg('a', 'A', at(0)), msg('s', 'system', at(1), 'system'), msg('b', 'A', at(2))], 'A'));
    expect(m.map((x) => [x.isFirstInGroup, x.isLastInGroup])).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
  });

  it('handles an empty list', () => {
    expect(groupMessages([], 'A')).toEqual([]);
  });
});
