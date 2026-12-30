import { logger } from '@/utils/logger';

import type { ServiceEvent } from '../types';
import { createPollingRealtime, POLL_PAGE, type AppStateSource } from './realtime';
import { memorySessionStorage, SessionKeeper } from './session';
import { createFakeServer, waitUntil } from './test-fakes';
import { createTransport } from './transport';

const SESSION = { userId: 'u1', token: 'tok_aaaaaaaaaaaaaaaaaaaa', expiresAt: '2027-02-01T00:00:00.000Z' };

function fakeAppState(initial = 'active') {
  let listener: ((state: string) => void) | null = null;
  const source: AppStateSource = {
    currentState: initial,
    addEventListener: (_type, l) => {
      listener = l;
      return { remove: () => (listener = null) };
    },
  };
  return { source, set: (state: string) => listener?.(state) };
}

function setup(opts: { signedIn?: boolean; appState?: AppStateSource | null } = {}) {
  const server = createFakeServer();
  const transport = createTransport({ baseUrl: 'https://api.test', fetch: server.fetch, language: () => 'en', retryDelayMs: () => 0 });
  const session = new SessionKeeper(memorySessionStorage(opts.signedIn === false ? null : SESSION));
  const realtime = createPollingRealtime({ transport, session, appState: opts.appState ?? null, intervalMs: 10, maxBackoffMs: 40 });
  const polls = () => server.calls('realtime.poll').map((r) => server.argsOf(r)[0]);
  return { server, session, realtime, polls };
}

const meUpdated = (n: number): ServiceEvent => ({ type: 'report.removed', reportId: `r${n}` });

describe('createPollingRealtime', () => {
  afterEach(() => jest.useRealTimers());

  it('starts from "now" (no cursor), then asks for what came after, and delivers the events', async () => {
    const { server, session, realtime, polls } = setup();
    let cursor = 100;
    server.on('realtime.poll', (req) => {
      const after = server.argsOf(req)[0];
      if (after === null) return { data: { events: [], cursor } };
      cursor++;
      return { data: { events: [meUpdated(cursor)], cursor } };
    });
    await session.get();
    const seen: ServiceEvent[] = [];
    const stop = realtime.subscribe((e) => seen.push(e));
    await waitUntil(() => seen.length >= 2);
    stop();
    expect(polls().slice(0, 3)).toEqual([null, 100, 101]);
    expect(seen.slice(0, 2)).toEqual([meUpdated(101), meUpdated(102)]);
    realtime.dispose();
  });

  it('does not poll without a listener or without a session', async () => {
    const { server, realtime, polls } = setup({ signedIn: false });
    server.on('realtime.poll', () => ({ data: { events: [], cursor: 1 } }));
    const stop = realtime.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(polls()).toHaveLength(0);
    stop();
    realtime.dispose();
  });

  it('starts when the user signs in and starts over with a new cursor for a new session', async () => {
    const { server, session, realtime, polls } = setup({ signedIn: false });
    server.on('realtime.poll', (req) => ({ data: { events: [], cursor: server.argsOf(req)[0] === null ? 7 : 8 } }));
    realtime.subscribe(() => undefined);
    await session.set(SESSION);
    await waitUntil(() => polls().length >= 2);
    await session.set({ ...SESSION, token: 'tok_bbbbbbbbbbbbbbbbbbbb' });
    await waitUntil(() => polls().filter((c) => c === null).length >= 2);
    await session.clear();
    const count = polls().length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(polls().length).toBeLessThanOrEqual(count + 1);
    realtime.dispose();
  });

  it('fetches the next page at once when a page is full', async () => {
    const { server, session, realtime, polls } = setup();
    let page = 0;
    server.on('realtime.poll', () => {
      page++;
      const events = page === 2 ? Array.from({ length: POLL_PAGE }, (_, i) => meUpdated(i)) : [];
      return { data: { events, cursor: page } };
    });
    await session.get();
    const seen: ServiceEvent[] = [];
    realtime.subscribe((e) => seen.push(e));
    await waitUntil(() => polls().length >= 3);
    expect(seen).toHaveLength(POLL_PAGE);
    realtime.dispose();
  });

  it('pauses in the background and catches up when the app returns', async () => {
    const app = fakeAppState('active');
    const { server, session, realtime, polls } = setup({ appState: app.source });
    server.on('realtime.poll', () => ({ data: { events: [], cursor: 1 } }));
    await session.get();
    realtime.subscribe(() => undefined);
    await waitUntil(() => polls().length >= 1);
    app.set('background');
    await new Promise((resolve) => setTimeout(resolve, 30));
    const paused = polls().length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(polls().length).toBeLessThanOrEqual(paused + 1);
    app.set('active');
    await waitUntil(() => polls().length >= paused + 2);
    realtime.dispose();
  });

  it('backs off after failures and recovers', async () => {
    const { server, session, realtime, polls } = setup();
    let n = 0;
    server.on('realtime.poll', () => (++n <= 3 ? { fail: true } : { data: { events: [meUpdated(n)], cursor: n } }));
    await session.get();
    const seen: ServiceEvent[] = [];
    realtime.subscribe((e) => seen.push(e));
    await waitUntil(() => seen.length >= 1, 3000);
    expect(polls().length).toBeGreaterThanOrEqual(4);
    realtime.dispose();
  });

  it('drops a cursor the server calls invalid and starts again from "now", with one warning', async () => {
    const { server, session, realtime, polls } = setup();
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    server.on('realtime.poll', (req) => {
      const after = server.argsOf(req)[0];
      if (after === null) return { data: { events: [], cursor: polls().length > 2 ? '100:7' : '9:1' } };
      if (after === '9:1') return { error: { code: 'invalid_input', message: 'Unknown cursor' }, status: 400 };
      return { data: { events: [meUpdated(1)], cursor: '100:8' } };
    });
    await session.get();
    const seen: ServiceEvent[] = [];
    realtime.subscribe((e) => seen.push(e));
    await waitUntil(() => seen.length >= 1);
    // From "now" again right after the refusal (no backoff doubling), then on with the new cursor.
    expect(polls().slice(0, 4)).toEqual([null, '9:1', null, '100:7']);
    expect(warn).toHaveBeenCalledTimes(1);
    realtime.dispose();
    warn.mockRestore();
  });

  it('keeps the cursor and backs off on other errors', async () => {
    const { server, session, realtime, polls } = setup();
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    let n = 0;
    server.on('realtime.poll', () => (++n === 2 ? { fail: true } : { data: { events: [], cursor: '5:5' } }));
    await session.get();
    realtime.subscribe(() => undefined);
    await waitUntil(() => polls().length >= 3);
    expect(polls().slice(0, 3)).toEqual([null, '5:5', '5:5']);
    realtime.dispose();
    warn.mockRestore();
  });
});
