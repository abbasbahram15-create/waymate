import type { HazardReport } from '@/services/types';

import { reportsAhead, reportsOnRoute, reportsToConfirm } from './alerts';
import { besideRoute, fixtureRoute, onRoute } from './test-route';

const route = fixtureRoute();

function report(id: string, location: HazardReport['location'], extra: Partial<HazardReport> = {}): HazardReport {
  return {
    id,
    type: 'police',
    location,
    createdAt: '2026-12-14T08:00:00.000Z',
    expiresAt: '2026-12-14T09:00:00.000Z',
    reporter: { id: 'u', alias: 'Rami', reputation: 10, avatarColor: '#1F4FD8' },
    stillThereCount: 0,
    notThereCount: 0,
    thanksCount: 0,
    ...extra,
  };
}

describe('reportsAhead', () => {
  const along = { alongM: 100 };
  it('includes a report 800 m ahead on the route', () => {
    const [hit] = reportsAhead(route, along, [report('a', onRoute(900))]);
    expect(Math.abs(hit.distanceM - 800)).toBeLessThan(20);
  });
  it('excludes a report behind the car', () => {
    expect(reportsAhead(route, { alongM: 400 }, [report('b', onRoute(200))])).toEqual([]);
  });
  it('excludes a report 200 m off the corridor', () => {
    expect(reportsAhead(route, along, [report('c', besideRoute(900, 200))])).toEqual([]);
  });
  it('excludes a report 1.6 km ahead', () => {
    expect(reportsAhead(route, { alongM: 0 }, [report('d', onRoute(1700))], 1500)).toEqual([]);
  });
  it('sorts nearest first', () => {
    const list = reportsAhead(route, along, [report('far', onRoute(1200)), report('near', onRoute(500))]);
    expect(list.map((r) => r.report.id)).toEqual(['near', 'far']);
  });
});

describe('reportsOnRoute', () => {
  it('counts every report on the route', () => {
    expect(reportsOnRoute(route, [report('a', onRoute(100)), report('b', onRoute(1900)), report('c', besideRoute(900, 300))])).toHaveLength(2);
  });
});

describe('reportsToConfirm', () => {
  const fix = { coords: onRoute(500) };
  it('keeps reports within 80 m without my vote', () => {
    const list = reportsToConfirm(fix, [
      report('near', onRoute(540)),
      report('voted', onRoute(540), { myVote: 'still_there' }),
      report('mine', onRoute(540), { mine: true }),
      report('far', onRoute(700)),
    ]);
    expect(list.map((r) => r.id)).toEqual(['near']);
  });
});
