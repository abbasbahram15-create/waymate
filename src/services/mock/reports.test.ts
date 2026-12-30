import { distanceM } from '@/utils/geo';

import { REPORT_LIFETIME_MIN } from '../rules/reports';
import { REPUTATION_POINTS } from '../rules/reputation';
import type { ID, LatLng } from '../types';
import type { MockBackend } from './index';
import { insertReport, recordVote } from './reports';
import { DEMO_USER_ID, SEED_IDS } from './seed-ids';
import { BAGHDAD, expectServiceError, recordEvents, signedInBackend, signIn, THURSDAY_NOON } from './test-helpers';

const MINUTE = 60_000;
const NEAR: LatLng = { latitude: 33.3301, longitude: 44.4232 };

/** A report by a simulated driver, created now. */
function othersReport(backend: MockBackend, type: 'police' | 'hazard' | 'traffic' = 'police', reporterId: ID = SEED_IDS.drivers.karwan) {
  return insertReport(backend.ctx, {
    type,
    subtype: type === 'police' ? 'police_visible' : type === 'hazard' ? 'hazard_pothole' : 'traffic_heavy',
    location: NEAR,
    reporterId,
  });
}

function reputationOf(backend: MockBackend, userId: ID): number {
  return backend.ctx.db.users[userId].reputation;
}

describe('demo reports', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: THURSDAY_NOON });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('lists the seeded reports near me, nearest first, without private data', async () => {
    const { backend } = await signedInBackend();
    const reports = await backend.services.reports.listNear(BAGHDAD, 5000);
    expect(reports).toHaveLength(10);
    const distances = reports.map((r) => distanceM(BAGHDAD, r.location));
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    const mine = reports.find((r) => r.id === SEED_IDS.myReport);
    expect(mine?.mine).toBe(true);
    for (const r of reports) {
      expect(r.reporter.alias.length).toBeGreaterThan(0);
      expect(Object.keys(r.reporter).sort()).toEqual(['alias', 'avatarColor', 'id', 'reputation']);
    }
    // A family name never appears in full: "Noor Hassan" is "Noor H.".
    expect(mine?.reporter.alias).toBe('Noor H.');
  });

  it('gives the reporter +5 and tells everyone listening', async () => {
    const { backend, me } = await signedInBackend();
    const before = reputationOf(backend, me);
    const { events } = recordEvents(backend);
    const report = await backend.services.reports.create({ type: 'hazard', subtype: 'hazard_pothole', location: NEAR, heading: 90 });
    expect(report).toMatchObject({ type: 'hazard', subtype: 'hazard_pothole', mine: true, stillThereCount: 0, notThereCount: 0 });
    expect(Date.parse(report.expiresAt) - Date.parse(report.createdAt)).toBe(REPORT_LIFETIME_MIN.hazard * MINUTE);
    expect(reputationOf(backend, me)).toBe(before + REPUTATION_POINTS.report);
    expect((await backend.services.profile.getMe()).reputation).toBe(before + 5);
    expect(events).toContainEqual({ type: 'report.upserted', report: expect.objectContaining({ id: report.id }) });
    expect(events).toContainEqual({ type: 'me.updated', me: expect.objectContaining({ reputation: before + 5 }) });
    expect((await backend.services.reports.listNear(NEAR, 1000)).map((r) => r.id)).toContain(report.id);
  });

  it('allows one report per 30 s and 10 per hour', async () => {
    const { backend } = await signedInBackend();
    const create = () => backend.services.reports.create({ type: 'traffic', subtype: 'traffic_heavy', location: NEAR });
    await create();
    const tooSoon = await expectServiceError(create(), 'rate_limited');
    expect(tooSoon.retryAfterS).toBe(30);
    jest.advanceTimersByTime(20_000);
    expect((await expectServiceError(create(), 'rate_limited')).retryAfterS).toBe(10);
    jest.advanceTimersByTime(10_000);
    await create(); // 2nd, at 30 s
    for (let i = 3; i <= 10; i++) {
      jest.advanceTimersByTime(30_000);
      await create();
    }
    jest.advanceTimersByTime(30_000);
    const hourly = await expectServiceError(create(), 'rate_limited');
    // The first report (at 0 s) leaves the hour window at 3600 s; it is now 300 s.
    expect(hourly.retryAfterS).toBe(3300);
    jest.advanceTimersByTime(3300 * 1000);
    await expect(create()).resolves.toBeDefined();
  });

  it('turns rapid taps into one report', async () => {
    const { backend } = await signedInBackend();
    const input = { type: 'police' as const, subtype: 'police_visible' as const, location: NEAR };
    const results = await Promise.allSettled([1, 2, 3].map(() => backend.services.reports.create(input)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'rate_limited' });
  });

  it('validates the input: subtypes belong to their type, notes are sanitised and capped at 140', async () => {
    const { backend } = await signedInBackend();
    const e = await expectServiceError(
      backend.services.reports.create({ type: 'traffic', subtype: 'police_visible', location: NEAR }),
      'invalid_input',
    );
    expect(e.details?.field).toBe('subtype');
    await expectServiceError(
      backend.services.reports.create({ type: 'traffic', location: { latitude: 95, longitude: 44 } }),
      'invalid_input',
    );
    const report = await backend.services.reports.create({
      type: 'hazard',
      location: NEAR,
      heading: -1,
      note: `  Big\u202E hole\u0007 ${'x'.repeat(300)}`,
    });
    expect(report.note?.startsWith('Big hole x')).toBe(true);
    expect(report.note?.length).toBe(140);
    expect(report.heading).toBeUndefined();
  });

  it('keeps one vote per user: repeating it changes nothing, changing it moves it', async () => {
    const { backend } = await signedInBackend();
    const report = othersReport(backend);
    let view = await backend.services.reports.vote(report.id, 'still_there');
    expect(view).toMatchObject({ stillThereCount: 1, notThereCount: 0, myVote: 'still_there' });
    view = await backend.services.reports.vote(report.id, 'still_there');
    expect(view).toMatchObject({ stillThereCount: 1, notThereCount: 0, myVote: 'still_there' });
    view = await backend.services.reports.vote(report.id, 'not_there');
    expect(view).toMatchObject({ stillThereCount: 0, notThereCount: 1, myVote: 'not_there' });
    const listed = (await backend.services.reports.listNear(NEAR, 500)).find((r) => r.id === report.id);
    expect(listed).toMatchObject({ stillThereCount: 0, notThereCount: 1, myVote: 'not_there' });
  });

  it('refuses votes and thanks on my own report', async () => {
    const { backend } = await signedInBackend();
    await expectServiceError(backend.services.reports.vote(SEED_IDS.myReport, 'still_there'), 'forbidden');
    await expectServiceError(backend.services.reports.thank(SEED_IDS.myReport), 'forbidden');
    // Input is validated first.
    await expectServiceError(backend.services.reports.vote(SEED_IDS.myReport, 'gone' as 'not_there'), 'invalid_input');
  });

  it('extends a report by half its lifetime per "still there", capped at now + lifetime, and gives the reporter +1', async () => {
    const backend = (await signedInBackend()).backend;
    const reporter = SEED_IDS.drivers.karwan;
    const start = Date.now();
    const capped = othersReport(backend, 'police', reporter); // 60 min → expires at start + 60
    const uncapped = othersReport(backend, 'police', reporter);
    const before = reputationOf(backend, reporter);

    jest.advanceTimersByTime(10 * MINUTE);
    // min(60 + 30, 10 + 60) = 70 minutes after the start.
    let view = await backend.services.reports.vote(capped.id, 'still_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
    expect(view.lastConfirmedAt).toBe(new Date(start + 10 * MINUTE).toISOString());
    expect(reputationOf(backend, reporter)).toBe(before + REPUTATION_POINTS.stillThere);

    jest.advanceTimersByTime(30 * MINUTE);
    // At 40 minutes: min(60 + 30, 40 + 60) = 90.
    view = await backend.services.reports.vote(uncapped.id, 'still_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 90 * MINUTE);
    expect(reputationOf(backend, reporter)).toBe(before + 2);

    // A "not there" vote never extends.
    await backend.services.auth.signOut();
    await signIn(backend, '+9647701111111');
    view = await backend.services.reports.vote(capped.id, 'not_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
  });

  it('flipping a vote back and forth neither keeps a report alive nor earns the reporter points', async () => {
    const { backend } = await signedInBackend();
    const reporter = SEED_IDS.drivers.karwan;
    const start = Date.now();
    const report = othersReport(backend, 'police', reporter); // expires at start + 60 min
    const before = reputationOf(backend, reporter);

    jest.advanceTimersByTime(10 * MINUTE);
    let view = await backend.services.reports.vote(report.id, 'still_there');
    // min(60 + 30, 10 + 60) = 70 minutes after the start.
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
    const confirmedAt = view.lastConfirmedAt;
    for (let i = 0; i < 6; i++) {
      jest.advanceTimersByTime(MINUTE);
      await backend.services.reports.vote(report.id, 'not_there');
      view = await backend.services.reports.vote(report.id, 'still_there');
    }
    expect(view).toMatchObject({ stillThereCount: 1, notThereCount: 0, myVote: 'still_there', lastConfirmedAt: confirmedAt });
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
    expect(reputationOf(backend, reporter)).toBe(before + REPUTATION_POINTS.stillThere);

    // Taking the confirmation back takes its point back.
    await backend.services.reports.vote(report.id, 'not_there');
    expect(reputationOf(backend, reporter)).toBe(before);
  });

  it('never tells me about reports of people I blocked, and refuses votes and thanks on them', async () => {
    const { backend } = await signedInBackend();
    const blocked = SEED_IDS.drivers.ali;
    const report = othersReport(backend, 'hazard', blocked);
    await backend.services.profile.block(blocked);
    const { events } = recordEvents(backend);

    othersReport(backend, 'police', blocked);
    // Someone else confirms their report.
    recordVote(backend.ctx, backend.ctx.db.reports[report.id], SEED_IDS.drivers.zainab, 'still_there');
    expect(events.filter((e) => e.type === 'report.upserted')).toEqual([]);

    await expectServiceError(backend.services.reports.vote(report.id, 'not_there'), 'not_found');
    await expectServiceError(backend.services.reports.thank(report.id), 'not_found');
    expect(backend.ctx.db.reports[report.id]).toMatchObject({ notThereCount: 0, thanksCount: 0 });

    // Reports of others still come.
    othersReport(backend, 'police', SEED_IDS.drivers.zainab);
    expect(events.filter((e) => e.type === 'report.upserted')).toHaveLength(1);
  });

  it('removes a report when "not there" reaches "still there" + 3, and tells listeners', async () => {
    const { backend } = await signedInBackend();
    const report = othersReport(backend, 'hazard');
    const { events } = recordEvents(backend);
    // Five different people (the first real number takes over the demo user).
    const phones = ['+9647701111111', '+9647702222222', '+9647703333333', '+9647504444444', '+9647805555555'];
    const votes = ['still_there', 'not_there', 'not_there', 'not_there'] as const;
    for (const [i, vote] of votes.entries()) {
      await backend.services.auth.signOut();
      await signIn(backend, phones[i]);
      await backend.services.reports.vote(report.id, vote);
    }
    // 3 "not there" against 1 "still there": still listed.
    expect(backend.ctx.db.reports[report.id]).toMatchObject({ stillThereCount: 1, notThereCount: 3 });
    expect(events.some((e) => e.type === 'report.removed')).toBe(false);
    await backend.services.auth.signOut();
    await signIn(backend, phones[4]);
    await backend.services.reports.vote(report.id, 'not_there');
    expect(backend.ctx.db.reports[report.id]).toBeUndefined();
    expect(events).toContainEqual({ type: 'report.removed', reportId: report.id });
    expect((await backend.services.reports.listNear(NEAR, 1000)).some((r) => r.id === report.id)).toBe(false);
    await expectServiceError(backend.services.reports.vote(report.id, 'still_there'), 'not_found');
  });

  it('never lists expired reports', async () => {
    const { backend } = await signedInBackend();
    const police = othersReport(backend, 'police');
    jest.advanceTimersByTime(59 * MINUTE);
    expect((await backend.services.reports.listNear(NEAR, 2000)).map((r) => r.id)).toContain(police.id);
    jest.advanceTimersByTime(2 * MINUTE);
    expect((await backend.services.reports.listNear(NEAR, 2000)).map((r) => r.id)).not.toContain(police.id);
    await expectServiceError(backend.services.reports.vote(police.id, 'still_there'), 'not_found');
    await expectServiceError(backend.services.reports.thank(police.id), 'not_found');
    // A day later every seeded report is gone too (closures last 24 h at most).
    jest.advanceTimersByTime(25 * 60 * MINUTE);
    expect(await backend.services.reports.listNear(BAGHDAD, 10_000)).toEqual([]);
  });

  it('counts one thanks per user and gives the reporter +1', async () => {
    const { backend } = await signedInBackend();
    const reporter = SEED_IDS.drivers.zainab;
    const report = othersReport(backend, 'hazard', reporter);
    const before = reputationOf(backend, reporter);
    let view = await backend.services.reports.thank(report.id);
    expect(view).toMatchObject({ thanksCount: 1, iThanked: true });
    view = await backend.services.reports.thank(report.id);
    expect(view.thanksCount).toBe(1);
    expect(reputationOf(backend, reporter)).toBe(before + REPUTATION_POINTS.thanks);
  });

  it('lets me remove only my own reports; undoing right away gives the rate limit back', async () => {
    const { backend, me } = await signedInBackend();
    const before = reputationOf(backend, me);
    const { events } = recordEvents(backend);
    const report = await backend.services.reports.create({ type: 'police', location: NEAR });
    await backend.services.reports.remove(report.id);
    expect(events).toContainEqual({ type: 'report.removed', reportId: report.id });
    expect(reputationOf(backend, me)).toBe(before);
    // Undo did not spend the 30 s limit.
    const again = await backend.services.reports.create({ type: 'police', location: NEAR });
    expect(reputationOf(backend, me)).toBe(before + 5);
    await expectServiceError(backend.services.reports.remove(othersReport(backend).id), 'forbidden');
    await expectServiceError(backend.services.reports.remove('rep-nope'), 'not_found');
    // Removing later still works, but the limit is not refunded.
    jest.advanceTimersByTime(40_000);
    await backend.services.reports.remove(again.id);
    jest.advanceTimersByTime(1000);
    await expect(backend.services.reports.create({ type: 'police', location: NEAR })).resolves.toBeDefined();
  });

  it('hides reports of people I blocked', async () => {
    const { backend } = await signedInBackend();
    const blocked = SEED_IDS.drivers.ali;
    const shown = othersReport(backend, 'hazard', blocked);
    expect((await backend.services.reports.listNear(NEAR, 2000)).some((r) => r.id === shown.id)).toBe(true);
    await backend.services.profile.block(blocked);
    expect((await backend.services.reports.listNear(NEAR, 2000)).some((r) => r.id === shown.id)).toBe(false);
    await backend.services.profile.unblock(blocked);
    expect((await backend.services.reports.listNear(NEAR, 2000)).some((r) => r.id === shown.id)).toBe(true);
  });

  it("never shows a reporter's stable user id to others; block and report-user accept the report's handle", async () => {
    const { backend, me } = await signedInBackend();
    const reporter = SEED_IDS.drivers.ali;
    const report = othersReport(backend, 'hazard', reporter);
    const mine = await backend.services.reports.create({ type: 'police', location: NEAR });
    const list = await backend.services.reports.listNear(NEAR, 2000);
    const theirs = list.find((r) => r.id === report.id);
    expect(theirs?.reporter.id).not.toBe(reporter);
    expect(JSON.stringify(theirs)).not.toContain(reporter);
    expect(list.find((r) => r.id === mine.id)?.reporter.id).toBe(me);
    const handle = theirs?.reporter.id ?? '';
    await backend.services.profile.reportUser(handle, 'scam');
    expect(backend.ctx.db.userReports.at(-1)?.userId).toBe(reporter);
    await backend.services.profile.block(handle);
    expect(backend.ctx.user(me)?.blocked).toContain(reporter);
    expect((await backend.services.reports.listNear(NEAR, 2000)).some((r) => r.id === report.id)).toBe(false);
    await expectServiceError(backend.services.profile.block('reporter:rep-nope'), 'not_found');
  });

  it('lists the 3 traffic segments near the centre, and none far away', async () => {
    const { backend } = await signedInBackend();
    const traffic = await backend.services.reports.listTraffic(BAGHDAD, 5000);
    expect(traffic.map((t) => t.severity).sort()).toEqual(['heavy', 'moderate', 'standstill']);
    for (const t of traffic) {
      expect(t.geometry.length).toBeGreaterThanOrEqual(2);
      expect(t.speedKmh).toBeGreaterThan(0);
    }
    expect(await backend.services.reports.listTraffic({ latitude: 30.5085, longitude: 47.7804 }, 5000)).toEqual([]);
  });

  it('needs a signed-in user to report, vote or thank', async () => {
    const { backend } = await signedInBackend();
    await backend.services.auth.signOut();
    await expectServiceError(backend.services.reports.create({ type: 'police', location: NEAR }), 'unauthorized');
    await expectServiceError(backend.services.reports.vote('rep-seed-1', 'still_there'), 'unauthorized');
    // Reading the map works signed out.
    expect((await backend.services.reports.listNear(BAGHDAD, 5000)).length).toBeGreaterThan(0);
    expect(backend.ctx.db.users[DEMO_USER_ID]).toBeDefined();
  });
});
