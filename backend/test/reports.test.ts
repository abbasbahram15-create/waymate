import { REPORT_LIFETIME_MIN } from '@/services/rules/reports';
import { REPUTATION_POINTS } from '@/services/rules/reputation';
import type { HazardReport, ID, LatLng, Me, TrafficSegment } from '@/services/types';
import { distanceM } from '@/utils/geo';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { insertBlock, insertReport as insertReportRow, insertThanks, insertUser, insertVote, readEvents, takeEvents } from './fixtures';
import { BAGHDAD, createTestBackend, expectServiceError, type TestBackend, THURSDAY_NOON, type TestUser } from './harness';

const MINUTE = 60_000;
const NEAR: LatLng = { latitude: 33.3301, longitude: 44.4232 };
/** A vertex of Al-Nidal St (a road the server knows). */
const NIDAL: LatLng = { latitude: 33.32541, longitude: 44.42141 };

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api.close();
});
beforeEach(async () => {
  await api.reset();
  await api.db`update app.app_config set value = '["traffic", "police", "accident", "hazard", "checkpoint", "closure"]'::jsonb where key = 'enabled_report_types'`;
  await api.db`update app.app_config set value = 'true'::jsonb where key = 'reports_enabled'`;
  api.clock.set(THURSDAY_NOON);
});

/** A live report near `NEAR` (unless the options place it elsewhere). */
const rep = (reporterId: ID, opts: Parameters<typeof insertReportRow>[2] = {}) =>
  insertReportRow(api, reporterId, { location: NEAR, ...opts });
const listNear = (user: TestUser, center = NEAR, radius = 2000) => user.client.call<HazardReport[]>('reports.listNear', center, radius);
const reputationOf = async (id: ID) =>
  (await api.db<{ reputation: number }[]>`select reputation from app.users where id = ${id}::uuid`)[0].reputation;
const newReport = (user: TestUser, extra: Record<string, unknown> = {}) =>
  user.client.call<HazardReport>('reports.create', { type: 'hazard', subtype: 'hazard_pothole', location: NEAR, ...extra });

describe('reports.listNear', () => {
  it('lists live reports nearest first, without private data, signed in or not', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const karwan = await insertUser(api, { displayName: 'Karwan Hassan', reputation: 70 });
    const far = await rep(karwan.id, { location: { latitude: 33.3401, longitude: 44.4232 } });
    const near = await rep(karwan.id, { location: { latitude: 33.3305, longitude: 44.4232 } });
    const mine = await rep(sara.id, { location: { latitude: 33.3321, longitude: 44.4232 }, type: 'hazard', subtype: 'hazard_pothole' });
    await rep(karwan.id, { location: { latitude: 33.3305, longitude: 44.4232 }, expiresAt: new Date(api.clock.now() - 1).toISOString() });
    await rep(karwan.id, { location: { latitude: 33.3305, longitude: 44.4232 }, removedAt: api.clock.iso(), removedReason: 'reporter' });

    const reports = await listNear(sara, NEAR, 5000);
    expect(reports.map((r) => r.id)).toEqual([near, mine, far]);
    for (const r of reports) {
      expect(Object.keys(r.reporter).sort()).toEqual(['alias', 'avatarColor', 'id', 'reputation']);
      expect(r.reporter.alias.length).toBeGreaterThan(0);
    }
    expect(reports.find((r) => r.id === mine)).toMatchObject({ mine: true, reporter: { id: sara.id, alias: 'Sara A.' } });
    // A family name never appears in full, and the reporter's id is an opaque handle.
    const theirs = reports.find((r) => r.id === near);
    expect(theirs).toMatchObject({ mine: false, reporter: { id: `reporter:${near}`, alias: 'Karwan H.', reputation: 70 } });
    expect(JSON.stringify(theirs)).not.toContain(karwan.id);
    expect(JSON.stringify(theirs)).not.toContain('Hassan');

    const anon = await api.client().call<HazardReport[]>('reports.listNear', NEAR, 5000);
    expect(anon.map((r) => r.id)).toEqual([near, mine, far]);
    expect(anon.every((r) => !r.mine && r.myVote === undefined && !r.iThanked)).toBe(true);
  });

  it('caps the radius at 25 km and validates the input', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const karwan = await insertUser(api);
    const at30km = await rep(karwan.id, { location: { latitude: 33.3301 + 0.27, longitude: 44.4232 } });
    const at20km = await rep(karwan.id, { location: { latitude: 33.3301 + 0.18, longitude: 44.4232 } });
    expect(distanceM(NEAR, { latitude: 33.3301 + 0.27, longitude: 44.4232 })).toBeGreaterThan(25_000);
    expect((await listNear(sara, NEAR, 100_000)).map((r) => r.id)).toEqual([at20km]);
    expect(at30km).toBeDefined();
    await expectServiceError(sara.client.call('reports.listNear', { latitude: 91, longitude: 0 }, 1000), 'invalid_input');
    await expectServiceError(sara.client.call('reports.listNear', NEAR, 0), 'invalid_input');
    await expectServiceError(sara.client.call('reports.listNear', NEAR, 'far'), 'invalid_input');
  });

  it('hides disabled report types, and reports of people who blocked me or whom I blocked', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await insertUser(api, { displayName: 'Ali Hassan' });
    const noor = await insertUser(api, { displayName: 'Noor Karim' });
    const police = await rep(noor.id, { type: 'police', subtype: 'police_visible' });
    const hazard = await rep(ali.id, { type: 'hazard', subtype: 'hazard_pothole' });
    expect((await listNear(sara)).map((r) => r.id).sort()).toEqual([police, hazard].sort());

    await api.db`update app.app_config set value = '["traffic", "hazard"]'::jsonb where key = 'enabled_report_types'`;
    expect((await listNear(sara)).map((r) => r.id)).toEqual([hazard]);
    await expectServiceError(sara.client.call('reports.vote', police, 'still_there'), 'not_found');
    await api.db`update app.app_config set value = '["traffic", "police", "accident", "hazard", "checkpoint", "closure"]'::jsonb where key = 'enabled_report_types'`;

    await insertBlock(api, sara.id, ali.id); // I blocked Ali
    expect((await listNear(sara)).map((r) => r.id)).toEqual([police]);
    await insertBlock(api, noor.id, sara.id); // Noor blocked me
    expect(await listNear(sara)).toEqual([]);
  });

  it('shows my own vote and thanks', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await insertUser(api);
    const id = await rep(noor.id, { stillThereCount: 1, thanksCount: 1 });
    await insertVote(api, id, sara.id, 'still_there');
    await insertThanks(api, id, sara.id);
    const [r] = await listNear(sara);
    expect(r).toMatchObject({ myVote: 'still_there', iThanked: true, stillThereCount: 1, thanksCount: 1 });
    const other = await api.signUp({ name: 'Ali Hassan' });
    const [seen] = await listNear(other);
    expect(seen.myVote).toBeUndefined();
    expect(seen.iThanked).toBe(false);
  });
});

describe('reports.create', () => {
  it('gives the reporter +5 and tells them', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await takeEvents(api);
    const report = await newReport(sara, { heading: 90 });
    expect(report).toMatchObject({ type: 'hazard', subtype: 'hazard_pothole', mine: true, stillThereCount: 0, notThereCount: 0 });
    expect(report.heading).toBe(90);
    expect(Date.parse(report.expiresAt) - Date.parse(report.createdAt)).toBe(REPORT_LIFETIME_MIN.hazard * MINUTE);
    expect(report.createdAt).toBe(api.clock.iso());
    expect((await sara.client.call<Me>('profile.getMe')).reputation).toBe(REPUTATION_POINTS.report);
    const events = (await readEvents(api, sara.id)).map((e) => e.ref);
    expect(events).toContainEqual({ type: 'report.upserted', reportId: report.id });
    expect(events).toContainEqual({ type: 'me.updated' });
    expect((await listNear(sara)).map((r) => r.id)).toContain(report.id);
  });

  it('allows one report per 30 s and 10 per hour', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const create = () => newReport(sara, { type: 'traffic', subtype: 'traffic_heavy' });
    await create();
    const tooSoon = await expectServiceError(create(), 'rate_limited');
    expect(tooSoon.retryAfterS).toBe(30);
    api.clock.advance(20_000);
    expect((await expectServiceError(create(), 'rate_limited')).retryAfterS).toBe(10);
    api.clock.advance(10_000);
    await create();
    for (let i = 3; i <= 10; i += 1) {
      api.clock.advance(30_000);
      await create();
    }
    api.clock.advance(30_000);
    const hourly = await expectServiceError(create(), 'rate_limited');
    // The first report (at 0 s) leaves the hour window at 3600 s; it is now 300 s.
    expect(hourly.retryAfterS).toBe(3300);
    api.clock.advance(3300 * 1000);
    await expect(create()).resolves.toBeDefined();
  });

  it('turns rapid taps into one report', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const results = await Promise.allSettled([1, 2, 3].map(() => newReport(sara, { type: 'police', subtype: 'police_visible' })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'rate_limited' });
    expect(await api.db`select 1 from app.reports`).toHaveLength(1);
  });

  it('returns the first answer to a retry with the same Idempotency-Key', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const input = { type: 'police', subtype: 'police_visible', location: NEAR };
    const first = await sara.client.callWith<HazardReport>({ idempotencyKey: 'report-key-0001' }, 'reports.create', input);
    const retry = await sara.client.callWith<HazardReport>({ idempotencyKey: 'report-key-0001' }, 'reports.create', input);
    expect(retry).toEqual(first);
    expect(await api.db`select 1 from app.reports`).toHaveLength(1);
    expect(await reputationOf(sara.id)).toBe(REPUTATION_POINTS.report);
  });

  it('validates: subtype belongs to its type, notes are sanitised and capped, location inside Iraq', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const e = await expectServiceError(newReport(sara, { type: 'traffic', subtype: 'police_visible' }), 'invalid_input');
    expect(e.details?.field).toBe('subtype');
    await expectServiceError(newReport(sara, { type: 'traffic', subtype: undefined, location: { latitude: 95, longitude: 44 } }), 'invalid_input');
    await expectServiceError(newReport(sara, { type: 'bogus' }), 'invalid_input');
    const kuwait = await expectServiceError(newReport(sara, { location: { latitude: 29.3759, longitude: 47.9774 } }), 'invalid_input');
    expect(kuwait.details?.field).toBe('location');
    // Nothing was spent by the refused ones.
    const report = await newReport(sara, { heading: -1, note: `  Big‮ hole\u0007 ${'x'.repeat(300)}` });
    expect(report.note?.startsWith('Big hole x')).toBe(true);
    expect(report.note).toHaveLength(140);
    expect(report.heading).toBeUndefined();
  });

  it('names the road in the reader\'s language', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const report = await newReport(sara, { location: NIDAL });
    expect(report.roadName).toBe('Al-Nidal St');
    const ar = await sara.client.withLang('ar').call<HazardReport[]>('reports.listNear', NIDAL, 500);
    expect(ar[0].roadName).toBe('شارع النضال');
  });

  it('refuses a disabled type (invalid_input) and everything while reports are paused (forbidden)', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await api.db`update app.app_config set value = '["traffic"]'::jsonb where key = 'enabled_report_types'`;
    const e = await expectServiceError(newReport(sara, { type: 'police', subtype: 'police_visible' }), 'invalid_input');
    expect(e.details?.field).toBe('type');
    await api.db`update app.app_config set value = 'false'::jsonb where key = 'reports_enabled'`;
    await expectServiceError(newReport(sara, { type: 'traffic', subtype: 'traffic_heavy' }), 'forbidden');
  });

  it('refuses a report far from the reporter\'s shared position, but not when nothing is shared', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    // Ali shares his position (Baghdad); Sara does not.
    await ali.client.call('presence.updateMyLocation', BAGHDAD, 90);
    const far = { latitude: 33.3301 + 0.1, longitude: 44.4232 }; // about 11 km away
    await expectServiceError(newReport(ali, { location: far }), 'invalid_input');
    await expect(newReport(sara, { location: far })).resolves.toBeDefined();
    await expect(newReport(ali, { location: { latitude: BAGHDAD.latitude + 0.01, longitude: BAGHDAD.longitude } })).resolves.toBeDefined();
    // An old fix says nothing about where he is now.
    api.clock.advance(31 * MINUTE);
    await expect(newReport(ali, { location: far })).resolves.toBeDefined();
  });

  it('needs a signed-in user', async () => {
    await expectServiceError(api.client().call('reports.create', { type: 'police', location: NEAR }), 'unauthorized');
    await expectServiceError(api.client().call('reports.vote', crypto.randomUUID(), 'still_there'), 'unauthorized');
    await expectServiceError(api.client().call('reports.thank', crypto.randomUUID()), 'unauthorized');
    await expectServiceError(api.client().call('reports.remove', crypto.randomUUID()), 'unauthorized');
  });
});

describe('reports.vote', () => {
  it('keeps one vote per user: repeating it changes nothing, changing it moves it', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await insertUser(api);
    const id = await rep(noor.id);
    const vote = (v: string) => sara.client.call<HazardReport>('reports.vote', id, v);
    expect(await vote('still_there')).toMatchObject({ stillThereCount: 1, notThereCount: 0, myVote: 'still_there' });
    expect(await vote('still_there')).toMatchObject({ stillThereCount: 1, notThereCount: 0, myVote: 'still_there' });
    expect(await vote('not_there')).toMatchObject({ stillThereCount: 0, notThereCount: 1, myVote: 'not_there' });
    const [listed] = await listNear(sara);
    expect(listed).toMatchObject({ id, stillThereCount: 0, notThereCount: 1, myVote: 'not_there' });
    const rows = await api.db`select 1 from app.report_votes`;
    expect(rows).toHaveLength(1);
  });

  it('refuses votes and thanks on my own report, and validates the vote first', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const report = await newReport(sara);
    await expectServiceError(sara.client.call('reports.vote', report.id, 'still_there'), 'forbidden');
    await expectServiceError(sara.client.call('reports.thank', report.id), 'forbidden');
    await expectServiceError(sara.client.call('reports.vote', report.id, 'gone'), 'invalid_input');
    await expectServiceError(sara.client.call('reports.vote', 'rep-nope', 'still_there'), 'not_found');
    await expectServiceError(sara.client.call('reports.vote', crypto.randomUUID(), 'still_there'), 'not_found');
  });

  it('extends a report by half its lifetime per "still there", capped at now + lifetime, and gives the reporter +1', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const karwan = await insertUser(api, { reputation: 10 });
    const start = api.clock.now();
    const expires = new Date(start + 60 * MINUTE).toISOString();
    const capped = await rep(karwan.id, { type: 'police', subtype: 'police_visible', expiresAt: expires });
    const uncapped = await rep(karwan.id, { type: 'police', subtype: 'police_visible', expiresAt: expires });

    api.clock.advance(10 * MINUTE);
    // min(60 + 30, 10 + 60) = 70 minutes after the start.
    let view = await sara.client.call<HazardReport>('reports.vote', capped, 'still_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
    expect(view.lastConfirmedAt).toBe(new Date(start + 10 * MINUTE).toISOString());
    expect(await reputationOf(karwan.id)).toBe(10 + REPUTATION_POINTS.stillThere);

    api.clock.advance(30 * MINUTE);
    // At 40 minutes: min(60 + 30, 40 + 60) = 90.
    view = await sara.client.call<HazardReport>('reports.vote', uncapped, 'still_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 90 * MINUTE);
    expect(await reputationOf(karwan.id)).toBe(12);

    // A "not there" vote never extends.
    view = await ali.client.call<HazardReport>('reports.vote', capped, 'not_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
  });

  it('flipping a vote back and forth neither keeps a report alive nor earns the reporter points', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const karwan = await insertUser(api, { reputation: 10 });
    const start = api.clock.now();
    const id = await rep(karwan.id, { type: 'police', subtype: 'police_visible', expiresAt: new Date(start + 60 * MINUTE).toISOString() });
    const vote = (v: string) => sara.client.call<HazardReport>('reports.vote', id, v);

    api.clock.advance(10 * MINUTE);
    let view = await vote('still_there');
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
    const confirmedAt = view.lastConfirmedAt;
    for (let i = 0; i < 6; i += 1) {
      api.clock.advance(MINUTE);
      await vote('not_there');
      view = await vote('still_there');
    }
    expect(view).toMatchObject({ stillThereCount: 1, notThereCount: 0, myVote: 'still_there', lastConfirmedAt: confirmedAt });
    expect(Date.parse(view.expiresAt)).toBe(start + 70 * MINUTE);
    expect(await reputationOf(karwan.id)).toBe(10 + REPUTATION_POINTS.stillThere);
    // Taking the confirmation back takes its point back.
    await vote('not_there');
    expect(await reputationOf(karwan.id)).toBe(10);
  });

  it('removes a report when "not there" reaches "still there" + 3, and tells reporter and voters', async () => {
    const voters = [] as TestUser[];
    for (const name of ['Sara Ahmed', 'Ali Hassan', 'Noor Karim', 'Omar Jaber', 'Lina Saad']) voters.push(await api.signUp({ name }));
    const karwan = await insertUser(api);
    const id = await rep(karwan.id, { type: 'hazard', subtype: 'hazard_pothole' });
    await takeEvents(api);
    const votes = ['still_there', 'not_there', 'not_there', 'not_there'] as const;
    for (const [i, vote] of votes.entries()) await voters[i].client.call('reports.vote', id, vote);
    // 3 "not there" against 1 "still there": still listed.
    expect(await listNear(voters[4])).toHaveLength(1);
    expect((await readEvents(api)).some((e) => e.ref.type === 'report.removed')).toBe(false);

    const last = await voters[4].client.call<HazardReport>('reports.vote', id, 'not_there');
    expect(last).toMatchObject({ stillThereCount: 1, notThereCount: 4, myVote: 'not_there' });
    expect(await listNear(voters[4])).toEqual([]);
    const removed = (await readEvents(api)).filter((e) => e.ref.type === 'report.removed');
    expect(removed.map((e) => e.userId).sort()).toEqual([karwan.id, ...voters.map((v) => v.id)].sort());
    expect(removed.every((e) => e.ref.type === 'report.removed' && e.ref.reportId === id)).toBe(true);
    await expectServiceError(voters[4].client.call('reports.vote', id, 'still_there'), 'not_found');
    const [row] = await api.db<{ removed_reason: string }[]>`select removed_reason from app.reports where id = ${id}::uuid`;
    expect(row.removed_reason).toBe('voted_away');
  });

  it('never counts a vote twice when requests arrive at once', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await insertUser(api);
    const id = await rep(noor.id);
    await Promise.all([
      sara.client.call('reports.vote', id, 'still_there'),
      sara.client.call('reports.vote', id, 'still_there'),
      ali.client.call('reports.vote', id, 'still_there'),
      ali.client.call('reports.vote', id, 'still_there'),
    ]);
    const [row] = await api.db<{ still_there_count: number; not_there_count: number }[]>`
      select still_there_count, not_there_count from app.reports where id = ${id}::uuid`;
    expect(row).toEqual({ still_there_count: 2, not_there_count: 0 });
    expect(await reputationOf(noor.id)).toBe(2);
  });

  it('answers "gone" for expired reports and for reporters on either side of a block', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await insertUser(api);
    const police = await rep(ali.id, { type: 'police', subtype: 'police_visible', expiresAt: new Date(api.clock.now() + 60 * MINUTE).toISOString() });
    api.clock.advance(59 * MINUTE);
    expect((await listNear(sara)).map((r) => r.id)).toContain(police);
    api.clock.advance(2 * MINUTE);
    expect(await listNear(sara)).toEqual([]);
    await expectServiceError(sara.client.call('reports.vote', police, 'still_there'), 'not_found');
    await expectServiceError(sara.client.call('reports.thank', police), 'not_found');

    const hazard = await rep(ali.id, { expiresAt: new Date(api.clock.now() + 60 * MINUTE).toISOString() });
    await insertBlock(api, sara.id, ali.id);
    await expectServiceError(sara.client.call('reports.vote', hazard, 'not_there'), 'not_found');
    await expectServiceError(sara.client.call('reports.thank', hazard), 'not_found');
    await api.db`delete from app.user_blocks`;
    await insertBlock(api, ali.id, sara.id);
    await expectServiceError(sara.client.call('reports.vote', hazard, 'not_there'), 'not_found');
    expect(await api.db`select 1 from app.report_votes`).toHaveLength(0);
  });
});

describe('reports of muted reporters', () => {
  // Blocking a report's author through its handle is a mute (profile.ts): their reports vanish for the muter only.
  const mute = (user: TestUser, reportId: ID) => user.client.call('profile.block', `reporter:${reportId}`);

  it('hides every report of the muted reporter from the muter: map, votes, thanks and traffic', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    const ali = await insertUser(api);
    const hazard = await rep(ali.id);
    const second = await rep(ali.id, { type: 'police', subtype: 'police_visible' });
    const traffic = await rep(ali.id, { type: 'traffic', subtype: 'traffic_heavy', location: NIDAL });
    const otherPerson = await rep((await insertUser(api)).id);
    expect((await listNear(sara)).map((r) => r.id).sort()).toEqual([hazard, second, traffic, otherPerson].sort());
    expect(await sara.client.call('reports.listTraffic', NIDAL, 3000)).toHaveLength(1);

    await mute(sara, hazard);
    // Every report of that person goes (not just the one pressed), the others stay.
    expect((await listNear(sara)).map((r) => r.id)).toEqual([otherPerson]);
    expect(await sara.client.call('reports.listTraffic', NIDAL, 3000)).toEqual([]);
    await expectServiceError(sara.client.call('reports.vote', second, 'still_there'), 'not_found');
    await expectServiceError(sara.client.call('reports.thank', traffic), 'not_found');
    expect(await api.db`select 1 from app.report_votes`).toHaveLength(0);
    // Nobody else is affected: the mute is private to the muter.
    expect((await listNear(noor)).map((r) => r.id).sort()).toEqual([hazard, second, traffic, otherPerson].sort());
    expect(await noor.client.call('reports.listTraffic', NIDAL, 3000)).toHaveLength(1);
    await expect(noor.client.call('reports.vote', hazard, 'still_there')).resolves.toMatchObject({ id: hazard });
    // The muter's own reports always show.
    const mine = await newReport(sara);
    expect((await listNear(sara)).map((r) => r.id)).toContain(mine.id);

    await sara.client.call('profile.unblock', `reporter:${hazard}`);
    expect((await listNear(sara)).map((r) => r.id).sort()).toEqual([hazard, second, traffic, otherPerson, mine.id].sort());
    expect(await sara.client.call('reports.listTraffic', NIDAL, 3000)).toHaveLength(1);
    await expect(sara.client.call('reports.vote', second, 'still_there')).resolves.toMatchObject({ id: second });
  });
});

describe('reports.thank', () => {
  it('counts one thanks per user and gives the reporter +1', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await insertUser(api, { reputation: 4 });
    const id = await rep(noor.id);
    let view = await sara.client.call<HazardReport>('reports.thank', id);
    expect(view).toMatchObject({ thanksCount: 1, iThanked: true });
    view = await sara.client.call<HazardReport>('reports.thank', id);
    expect(view.thanksCount).toBe(1);
    expect(await reputationOf(noor.id)).toBe(4 + REPUTATION_POINTS.thanks);
    expect((await readEvents(api, noor.id)).map((e) => e.ref)).toContainEqual({ type: 'report.upserted', reportId: id });
  });
});

describe('reports.remove', () => {
  it('lets me remove only my own reports; undoing right away gives the rate limit back', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await insertUser(api);
    const other = await rep(noor.id);
    await takeEvents(api);
    const report = await newReport(sara, { type: 'police', subtype: 'police_visible' });
    expect(await reputationOf(sara.id)).toBe(5);
    await sara.client.call('reports.remove', report.id);
    expect((await readEvents(api, sara.id)).map((e) => e.ref)).toContainEqual({ type: 'report.removed', reportId: report.id });
    expect(await reputationOf(sara.id)).toBe(0);
    expect(await listNear(sara)).toHaveLength(1);
    // Undo did not spend the 30 s limit.
    const again = await newReport(sara, { type: 'police', subtype: 'police_visible' });
    expect(await reputationOf(sara.id)).toBe(5);
    await expectServiceError(sara.client.call('reports.remove', other), 'forbidden');
    await expectServiceError(sara.client.call('reports.remove', 'rep-nope'), 'not_found');
    await expectServiceError(sara.client.call('reports.remove', crypto.randomUUID()), 'not_found');
    // Removing later still works, but the limit is not refunded.
    api.clock.advance(40_000);
    await sara.client.call('reports.remove', again.id);
    api.clock.advance(1000);
    await expect(newReport(sara, { type: 'police', subtype: 'police_visible' })).resolves.toBeDefined();
    // Gone is gone.
    await expectServiceError(sara.client.call('reports.remove', report.id), 'not_found');
  });

  it('tells the people who voted, and never takes the reporter below 0 points', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const report = await newReport(sara);
    await ali.client.call('reports.vote', report.id, 'still_there');
    await api.db`update app.users set reputation = 2 where id = ${sara.id}::uuid`;
    await takeEvents(api);
    await sara.client.call('reports.remove', report.id);
    expect(await reputationOf(sara.id)).toBe(0);
    expect((await readEvents(api, ali.id)).map((e) => e.ref)).toEqual([{ type: 'report.removed', reportId: report.id }]);
    expect(await listNear(ali)).toEqual([]);
  });
});

describe('reports privacy', () => {
  it('never shows a reporter\'s user id, phone or full name to others', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const mine = await newReport(sara);
    for (const answer of [
      await listNear(ali),
      [await ali.client.call<HazardReport>('reports.vote', mine.id, 'still_there')],
      [await ali.client.call<HazardReport>('reports.thank', mine.id)],
    ]) {
      const text = JSON.stringify(answer);
      expect(text).not.toContain(sara.id);
      expect(text).not.toContain(sara.phone);
      expect(text).not.toContain('Ahmed');
      expect(text).toContain(`reporter:${mine.id}`);
    }
    // Sara sees her own id on her own report only.
    expect((await listNear(sara))[0].reporter.id).toBe(sara.id);
    // The handle stops working once the report is gone: no way to find the person again.
    await sara.client.call('reports.remove', mine.id);
    await expectServiceError(ali.client.call('profile.block', `reporter:${mine.id}`), 'not_found');
  });
});

describe('reports.listTraffic', () => {
  it('draws a traffic report on the known road it is on, never from other report types', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const noor = await insertUser(api);
    const id = await rep(noor.id, { type: 'traffic', subtype: 'traffic_standstill', location: NIDAL, expiresAt: new Date(api.clock.now() + 30 * MINUTE).toISOString() });
    await rep(noor.id, { type: 'police', subtype: 'police_visible', location: NIDAL });
    await rep(noor.id, { type: 'traffic', subtype: 'traffic_heavy', location: { latitude: 33.0, longitude: 44.0 } }); // no known road
    const segments = await sara.client.call<TrafficSegment[]>('reports.listTraffic', NIDAL, 3000);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ id: `report:${id}`, severity: 'standstill', speedKmh: 4 });
    expect(segments[0].geometry.length).toBeGreaterThanOrEqual(2);
    expect(segments[0].delayS).toBeGreaterThan(0);
    expect(JSON.stringify(segments)).not.toContain(noor.id);
    // None far away, and none once the report expired or the viewer blocked its reporter.
    expect(await sara.client.call('reports.listTraffic', { latitude: 30.5085, longitude: 47.7804 }, 5000)).toEqual([]);
    await insertBlock(api, sara.id, noor.id);
    expect(await sara.client.call('reports.listTraffic', NIDAL, 3000)).toEqual([]);
    await api.db`delete from app.user_blocks`;
    api.clock.advance(31 * MINUTE);
    expect(await sara.client.call('reports.listTraffic', NIDAL, 3000)).toEqual([]);
  });

  it('publishes speed samples only with 3 different people, and keeps no user id in them', async () => {
    const people = [] as TestUser[];
    for (const name of ['Sara Ahmed', 'Ali Hassan', 'Noor Karim']) people.push(await api.signUp({ name }));
    const share = (u: TestUser, speed: number) => u.client.call('presence.updateMyLocation', NIDAL, 90, speed);

    await share(people[0], 6);
    await share(people[1], 7);
    // The same person twice is still one person.
    api.clock.advance(5000);
    await share(people[1], 6);
    expect(await people[0].client.call('reports.listTraffic', NIDAL, 3000)).toEqual([]);

    await share(people[2], 5);
    const segments = await people[0].client.call<TrafficSegment[]>('reports.listTraffic', NIDAL, 3000);
    expect(segments).toHaveLength(1);
    expect(segments[0].id).toMatch(/^samples:/);
    expect(segments[0].severity).toBe('standstill');
    expect(JSON.stringify(segments)).not.toMatch(new RegExp(people.map((p) => p.id).join('|')));

    // The table has no user id; the contributor is a hash, not an id.
    const columns = await api.db<{ column_name: string }[]>`
      select column_name from information_schema.columns where table_schema = 'app' and table_name = 'traffic_samples'`;
    expect(columns.map((c) => c.column_name)).not.toContain('user_id');
    const rows = await api.db<{ contributor: string; cell_lat: number }[]>`select contributor, cell_lat from app.traffic_samples`;
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      for (const p of people) expect(r.contributor).not.toContain(p.id);
      expect(r.cell_lat).not.toBe(NIDAL.latitude); // the cell centre, not the exact point
    }
    // Old samples are not traffic now.
    api.clock.advance(11 * MINUTE);
    expect(await people[0].client.call('reports.listTraffic', NIDAL, 3000)).toEqual([]);
  });

  it('keeps each sample point as a geography column and finds samples near the map through its GiST index', async () => {
    // The column is generated from the cell centre, so no writer has to keep it in step.
    await api.db`
      insert into app.traffic_samples (cell, cell_lat, cell_lng, speed_kmh, contributor, sampled_at)
      values ('c1', ${NIDAL.latitude}::float8, ${NIDAL.longitude}::float8, 5, 'x', ${api.clock.iso()}::timestamptz)`;
    const [row] = await api.db<{ same: boolean; kind: string; srid: number }[]>`
      select st_equals(geog::geometry, st_setsrid(st_makepoint(cell_lng, cell_lat), 4326)) as same,
             geometrytype(geog::geometry) as kind, st_srid(geog::geometry) as srid
      from app.traffic_samples`;
    expect(row).toEqual({ same: true, kind: 'POINT', srid: 4326 });

    // Samples from all over Iraq, all fresh (so the time filter alone cannot narrow anything down).
    await api.db`
      insert into app.traffic_samples (cell, cell_lat, cell_lng, speed_kmh, contributor, sampled_at)
      select 'c' || g, 29.0 + random() * 8, 39.0 + random() * 9, 20, 'p' || (g % 7), ${api.clock.iso()}::timestamptz
      from generate_series(1, 6000) g`;
    await api.db`analyze app.traffic_samples`;
    // The predicate of `reports.listTraffic` (backend/src/services/reports.ts `trafficNear`), as the planner sees it.
    const plan = await api.db.begin(async (tx) => {
      await tx`set local enable_seqscan = off`;
      const lines = await tx<{ 'QUERY PLAN': string }[]>`
        explain
        select cell, max(cell_lat) as lat, max(cell_lng) as lng, avg(speed_kmh)::float8 as speed, count(distinct contributor)
        from app.traffic_samples
        where sampled_at > ${new Date(api.clock.now() - 10 * MINUTE).toISOString()}::timestamptz and sampled_at <= ${api.clock.iso()}::timestamptz
          and st_dwithin(geog, st_makepoint(${NIDAL.longitude}::float8, ${NIDAL.latitude}::float8)::geography, 4000::float8)
        group by cell`;
      return lines.map((l) => l['QUERY PLAN']).join('\n');
    });
    expect(plan).toContain('traffic_samples_geog_idx');
  });

  it('reads only samples near the map: a busy cell far away is not part of the answer', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const slow = (cell: string, lat: number, lng: number) => api.db`
      insert into app.traffic_samples (cell, cell_lat, cell_lng, speed_kmh, contributor, sampled_at)
      select ${cell}, ${lat}::float8, ${lng}::float8, 5, 'p' || g, ${api.clock.iso()}::timestamptz from generate_series(1, 3) g`;
    // Three people at a cell on a known road in Baghdad, and three in Basra, far from every known road.
    await slow('near', NIDAL.latitude, NIDAL.longitude);
    await slow('far', 30.5085, 47.7804);
    const segments = await sara.client.call<TrafficSegment[]>('reports.listTraffic', NIDAL, 3000);
    expect(segments.map((s) => s.id)).toEqual(['samples:near']);
    expect(await sara.client.call('reports.listTraffic', { latitude: 30.5085, longitude: 47.7804 }, 3000)).toEqual([]);
  });

  it('does not count fast samples as traffic, and ignores parked people', async () => {
    const people = [] as TestUser[];
    for (const name of ['Sara Ahmed', 'Ali Hassan', 'Noor Karim']) people.push(await api.signUp({ name }));
    for (const p of people) await p.client.call('presence.updateMyLocation', NIDAL, 90, 60);
    expect(await people[0].client.call('reports.listTraffic', NIDAL, 3000)).toEqual([]);
    api.clock.advance(MINUTE);
    for (const p of people) await p.client.call('presence.updateMyLocation', NIDAL, 90, 0);
    expect(await api.db`select 1 from app.traffic_samples where speed_kmh < 1`).toHaveLength(0);
  });

  it('works signed out and validates the area', async () => {
    const noor = await insertUser(api);
    await rep(noor.id, { type: 'traffic', subtype: 'traffic_heavy', location: NIDAL });
    expect(await api.client().call<TrafficSegment[]>('reports.listTraffic', NIDAL, 3000)).toHaveLength(1);
    await expectServiceError(api.client().call('reports.listTraffic', { latitude: 200, longitude: 0 }, 3000), 'invalid_input');
  });
});
