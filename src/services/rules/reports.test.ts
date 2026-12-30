import type { HazardReport } from '../types';

import {
  REPORT_LIFETIME_MIN,
  REPORT_SUBTYPES,
  REPORT_TYPES,
  applyVote,
  isReportActive,
  reportFreshness,
  reportTypeOfSubtype,
  shouldRemove,
} from './reports';

const T0 = Date.parse('2026-12-05T08:00:00.000Z');
const MIN = 60_000;

function report(type: HazardReport['type'], overrides: Partial<HazardReport> = {}): HazardReport {
  return {
    id: 'r1',
    type,
    location: { latitude: 33.3, longitude: 44.4 },
    createdAt: new Date(T0).toISOString(),
    expiresAt: new Date(T0 + REPORT_LIFETIME_MIN[type] * MIN).toISOString(),
    reporter: { id: 'u1', alias: 'Noor H.', reputation: 10, avatarColor: '#1F6FEB' },
    stillThereCount: 0,
    notThereCount: 0,
    thanksCount: 0,
    ...overrides,
  };
}

describe('report constants', () => {
  it('matches the agreed lifetimes and subtype lists', () => {
    expect(REPORT_LIFETIME_MIN).toEqual({ traffic: 30, police: 60, accident: 120, hazard: 240, checkpoint: 120, closure: 1440 });
    expect(REPORT_TYPES).toEqual(['traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure']);
    expect(REPORT_SUBTYPES.traffic).toEqual(['traffic_moderate', 'traffic_heavy', 'traffic_standstill']);
    expect(REPORT_SUBTYPES.hazard).toEqual([
      'hazard_object',
      'hazard_pothole',
      'hazard_stopped_vehicle',
      'hazard_flood',
      'hazard_dust',
      'hazard_fog',
      'hazard_construction',
    ]);
    expect(REPORT_SUBTYPES.checkpoint).toEqual(['checkpoint_normal', 'checkpoint_slow', 'checkpoint_closed']);
    expect(reportTypeOfSubtype('closure_lane')).toBe('closure');
  });
});

describe('applyVote', () => {
  it('extends expiry by half the lifetime on "still there"', () => {
    // Hazard (240 min) voted at +200 min: +120 min → +360, below the cap of now + 240 = +440.
    const next = applyVote(report('hazard'), 'still_there', T0 + 200 * MIN);
    expect(Date.parse(next.expiresAt)).toBe(T0 + 360 * MIN);
    expect(next.stillThereCount).toBe(1);
    expect(next.myVote).toBe('still_there');
    expect(next.lastConfirmedAt).toBe(new Date(T0 + 200 * MIN).toISOString());
  });

  it('caps the extension at now + lifetime', () => {
    // Traffic (30 min) voted at +10 min: +15 → +45, capped at now + 30 = +40.
    const next = applyVote(report('traffic'), 'still_there', T0 + 10 * MIN);
    expect(Date.parse(next.expiresAt)).toBe(T0 + 40 * MIN);
    // Accepts a Date as well.
    expect(applyVote(report('traffic'), 'still_there', new Date(T0 + 10 * MIN)).expiresAt).toBe(next.expiresAt);
  });

  it('replaces a previous vote instead of adding one', () => {
    const r = report('police', { stillThereCount: 2, notThereCount: 1, myVote: 'still_there' });
    const next = applyVote(r, 'not_there', T0 + MIN);
    expect(next.stillThereCount).toBe(1);
    expect(next.notThereCount).toBe(2);
    expect(next.myVote).toBe('not_there');
    expect(next.expiresAt).toBe(r.expiresAt);
  });

  it('ignores a repeated vote', () => {
    const r = report('police', { stillThereCount: 2, myVote: 'still_there' });
    const next = applyVote(r, 'still_there', T0 + 5 * MIN);
    expect(next.stillThereCount).toBe(2);
    expect(next.expiresAt).toBe(r.expiresAt);
  });

  it('uses an explicit previous vote (server side, where myVote is the viewer’s)', () => {
    const r = report('police', { stillThereCount: 1, notThereCount: 0 });
    const next = applyVote(r, 'not_there', T0 + MIN, 'still_there');
    expect(next.stillThereCount).toBe(0);
    expect(next.notThereCount).toBe(1);
  });

  it('never mutates its input', () => {
    const r = report('accident');
    const copy = JSON.parse(JSON.stringify(r));
    applyVote(r, 'still_there', T0 + MIN);
    expect(r).toEqual(copy);
  });
});

describe('shouldRemove and activity', () => {
  it('removes at notThere = stillThere + 3', () => {
    expect(shouldRemove(report('police', { stillThereCount: 1, notThereCount: 3 }))).toBe(false);
    expect(shouldRemove(report('police', { stillThereCount: 1, notThereCount: 4 }))).toBe(true);
    expect(shouldRemove(report('police', { stillThereCount: 0, notThereCount: 3 }))).toBe(true);
  });

  it('knows when a report expired and how fresh it is', () => {
    const r = report('traffic');
    expect(isReportActive(r, T0 + 29 * MIN)).toBe(true);
    expect(isReportActive(r, T0 + 30 * MIN)).toBe(false);
    expect(reportFreshness(r, T0)).toBe(1);
    expect(reportFreshness(r, T0 + 15 * MIN)).toBeCloseTo(0.5, 5);
    expect(reportFreshness(r, T0 + 60 * MIN)).toBe(0);
  });
});
