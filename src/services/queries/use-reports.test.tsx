/**
 * Optimistic report votes (plan F2 Step 8): the counts change at once, roll back exactly when the server
 * refuses, and take the server's copy when it accepts.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as servicesModule from '@/services';
import { setLogSink } from '@/utils/logger';

import { ServiceError } from '../contracts';
import type { MockBackend } from '../mock';
import { BAGHDAD, ERBIL } from '../mock/test-helpers';
import type { HazardReport, ID, LatLng } from '../types';
import { clearTestClients, queryWrapper } from './testing';
import { useReportsNear, useVoteReport } from './use-reports';

jest.mock('@/services', () => {
  const helpers = jest.requireActual<typeof import('@/services/mock/test-helpers')>('@/services/mock/test-helpers');
  const contracts = jest.requireActual<typeof import('@/services/contracts')>('@/services/contracts');
  const backend = helpers.testBackend();
  return { ...contracts, services: backend.services, testBackend: backend };
});

const backend = (servicesModule as unknown as { testBackend: MockBackend }).testBackend;
const { services } = backend;

const find = (list: HazardReport[] | undefined, id: ID) => list?.find((r) => r.id === id);

let me: ID;

beforeAll(async () => {
  setLogSink(() => {});
  await services.demo?.ensureSeeded?.(BAGHDAD);
  const session = await services.demo?.signInDemoUser?.();
  if (!session) throw new Error('signInDemoUser is missing');
  me = session.userId;
});

afterAll(() => {
  backend.dispose();
  setLogSink(null);
});

afterEach(() => {
  jest.restoreAllMocks();
  clearTestClients();
});

async function renderVoting() {
  const { wrapper } = queryWrapper();
  const hook = await renderHook(() => ({ near: useReportsNear(BAGHDAD), vote: useVoteReport() }), { wrapper });
  await waitFor(() => expect(hook.result.current.near.data?.length).toBeGreaterThan(0));
  const report = hook.result.current.near.data?.find((r) => !r.mine && r.reporter.id !== me && !r.myVote);
  if (!report) throw new Error('No report to vote on near Baghdad');
  return { ...hook, report };
}

describe('useVoteReport', () => {
  it('shows the vote at once and rolls back when the server refuses', async () => {
    const { result, report, unmount } = await renderVoting();

    let refuse: (error: unknown) => void = () => {};
    jest
      .spyOn(services.reports, 'vote')
      .mockImplementation(() => new Promise<HazardReport>((_resolve, reject) => (refuse = reject)));

    await act(async () => {
      result.current.vote.mutate({ reportId: report.id, vote: 'still_there' });
    });

    // Optimistic: one more "still there", my vote shown, the report lives longer.
    await waitFor(() => expect(find(result.current.near.data, report.id)?.stillThereCount).toBe(report.stillThereCount + 1));
    const optimistic = find(result.current.near.data, report.id);
    expect(optimistic?.myVote).toBe('still_there');
    expect(Date.parse(optimistic?.expiresAt ?? '')).toBeGreaterThanOrEqual(Date.parse(report.expiresAt));

    await act(async () => {
      refuse(new ServiceError('rate_limited', 'Too many votes', { retryAfterS: 30 }));
    });

    await waitFor(() => expect(result.current.vote.isError).toBe(true));
    expect(find(result.current.near.data, report.id)).toEqual(report);
    await unmount();
  });

  it("leaves lists without the report alone: another area's first load still finishes", async () => {
    const { wrapper } = queryWrapper();
    const hook = await renderHook(
      ({ there }: { there: LatLng | null }) => ({ here: useReportsNear(BAGHDAD), there: useReportsNear(there), vote: useVoteReport() }),
      { wrapper, initialProps: { there: null } },
    );
    await waitFor(() => expect(hook.result.current.here.data?.length).toBeGreaterThan(0));
    const report = hook.result.current.here.data?.find((r) => !r.mine && !r.myVote);
    if (!report) throw new Error('No report to vote on near Baghdad');

    // The map moves on to Erbil; its reports are still loading while I vote.
    const listNear = services.reports.listNear;
    let arrive: () => void = () => {};
    jest.spyOn(services.reports, 'listNear').mockImplementationOnce(
      (center: LatLng, radiusM: number) =>
        new Promise<HazardReport[]>((resolve, reject) => {
          arrive = () => void listNear(center, radiusM).then(resolve, reject);
        }),
    );
    await hook.rerender({ there: ERBIL });
    expect(hook.result.current.there.isLoading).toBe(true);
    await act(async () => {
      hook.result.current.vote.mutate({ reportId: report.id, vote: 'still_there' });
    });
    await waitFor(() => expect(hook.result.current.vote.isSuccess).toBe(true));

    await act(async () => arrive());
    await waitFor(() => expect(hook.result.current.there.isSuccess).toBe(true));
    await hook.unmount();
  });

  it("keeps the server's copy when the vote goes through", async () => {
    const { result, report, unmount } = await renderVoting();

    await act(async () => {
      result.current.vote.mutate({ reportId: report.id, vote: 'not_there' });
    });

    await waitFor(() => expect(result.current.vote.isSuccess).toBe(true));
    const after = find(result.current.near.data, report.id);
    expect(after?.myVote).toBe('not_there');
    expect(after?.notThereCount).toBe(report.notThereCount + 1);
    expect(after?.stillThereCount).toBe(report.stillThereCount);
    await unmount();
  });
});
