import type { HazardReport, Me, Place, PublicProfile } from '@/services/types';
import { LIMITS } from '@/utils/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { insertBlock, insertDriver, insertReport, insertUser, readEvents, takeEvents } from './fixtures';
import { createTestBackend, expectServiceError, type TestBackend, THURSDAY_NOON } from './harness';

let api: TestBackend;

beforeAll(async () => {
  api = await createTestBackend();
});
afterAll(async () => {
  await api.close();
});
beforeEach(async () => {
  await api.reset();
  api.clock.set(THURSDAY_NOON);
});

/** A real 1x1 PNG. */
const PNG_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const HOME: Place = {
  id: 'pin-home',
  name: '  My   home ',
  location: { latitude: 33.3001, longitude: 44.4102 },
  kind: 'pin',
};

describe('profile.getMe / getPublicProfile', () => {
  it('shows the phone number and places only to their owner', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await sara.client.call('profile.updateMe', { homePlace: HOME });

    const mine = await sara.client.call<Me>('profile.getMe');
    expect(mine).toMatchObject({ id: sara.id, phone: sara.phone, displayName: 'Sara Ahmed', hasDriverProfile: false });
    expect(mine.homePlace).toMatchObject({ name: 'My home', kind: 'home' });

    const seenByAli = await ali.client.call<PublicProfile>('profile.getPublicProfile', sara.id);
    expect(seenByAli).toMatchObject({ id: sara.id, displayName: 'Sara Ahmed', isDriver: false });
    const text = JSON.stringify(seenByAli);
    expect(text).not.toContain(sara.phone);
    expect(text).not.toContain('+964');
    expect(text).not.toContain('33.3001');
    expect(text).not.toContain('homePlace');
    expect(Object.keys(seenByAli)).not.toContain('phone');

    // Ali's own phone is in his own getMe only.
    expect(JSON.stringify(await sara.client.call('profile.getPublicProfile', ali.id))).not.toContain(ali.phone);
  });

  it('knows drivers and their verification, and answers not_found for unknown or malformed ids', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ahmed = await insertUser(api, { displayName: 'Ahmed Karim' });
    await insertDriver(api, ahmed.id, { verification: 'verified' });
    expect(await sara.client.call('profile.getPublicProfile', ahmed.id)).toMatchObject({
      id: ahmed.id,
      isDriver: true,
      driverVerified: true,
    });
    await expectServiceError(sara.client.call('profile.getPublicProfile', crypto.randomUUID()), 'not_found');
    await expectServiceError(sara.client.call('profile.getPublicProfile', 'usr-nobody'), 'not_found');
    await expectServiceError(sara.client.call('profile.getPublicProfile', ''), 'invalid_input');
  });

  it('needs a signed-in user', async () => {
    const anon = api.client();
    await expectServiceError(anon.call('profile.getMe'), 'unauthorized');
    await expectServiceError(anon.call('profile.getPublicProfile', crypto.randomUUID()), 'unauthorized');
    await expectServiceError(anon.call('profile.block', crypto.randomUUID()), 'unauthorized');
    await expectServiceError(anon.call('profile.unblock', crypto.randomUUID()), 'unauthorized');
    await expectServiceError(anon.call('profile.listBlocked'), 'unauthorized');
    await expectServiceError(anon.call('profile.reportUser', crypto.randomUUID(), 'other'), 'unauthorized');
    await expectServiceError(anon.call('profile.updateMe', { displayName: 'Noor' }), 'unauthorized');
  });

  it('hides a suspended person and people on either side of a block', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const gone = await insertUser(api, { displayName: 'Suspended Sam', suspended: true });
    await expectServiceError(sara.client.call('profile.getPublicProfile', gone.id), 'not_found');

    await sara.client.call('profile.block', ali.id);
    await expectServiceError(sara.client.call('profile.getPublicProfile', ali.id), 'not_found');
    await expectServiceError(ali.client.call('profile.getPublicProfile', sara.id), 'not_found');
    // Your own profile is always there.
    await expect(sara.client.call('profile.getPublicProfile', sara.id)).resolves.toMatchObject({ id: sara.id });
    await sara.client.call('profile.unblock', ali.id);
    await expect(ali.client.call('profile.getPublicProfile', sara.id)).resolves.toMatchObject({ id: sara.id });
  });

  it('shows a deleted account as "Deleted user" in the reader\'s language, without private data', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const gone = await insertUser(api, { displayName: 'Hidden Name', phone: null, deleted: true });
    const en = await sara.client.call<PublicProfile>('profile.getPublicProfile', gone.id);
    expect(en.displayName).toBe('Deleted user');
    const ar = await sara.client.withLang('ar').call<PublicProfile>('profile.getPublicProfile', gone.id);
    expect(ar.displayName).toBe('مستخدم محذوف');
    expect(JSON.stringify(en)).not.toContain('Hidden Name');
  });
});

describe('profile.updateMe', () => {
  it('sanitises and caps the values, keeps spellings of the same name and drops them for a new one', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const call = <T>(patch: unknown) => sara.client.call<T>('profile.updateMe', patch);
    const arName = 'نور حسن';
    const ckbName = 'نوور حەسەن';

    let me = await call<Me>({ displayName: '  Noor ‮  Hassan\u0007 ', altNames: { ar: arName, ckb: ckbName } });
    expect(me.displayName).toBe('Noor Hassan');
    expect(me.altNames).toEqual({ ar: arName, ckb: ckbName });
    // The same name keeps its spellings.
    me = await call<Me>({ displayName: 'Noor Hassan', languages: ['ar'] });
    expect(me.altNames).toEqual({ ar: arName, ckb: ckbName });
    // A new name drops them.
    me = await call<Me>({ displayName: 'Noor Ali' });
    expect(me.altNames).toBeUndefined();

    me = await call<Me>({ displayName: 'x'.repeat(60), languages: ['ar', 'ar', 'ckb'] });
    expect(me.displayName).toHaveLength(LIMITS.nameMax);
    expect(me.languages).toEqual(['ar', 'ckb']);

    me = await call<Me>({ homePlace: HOME, workPlace: { ...HOME, id: 'w', name: 'Office' }, altNames: { ar: 'نور' } });
    expect(me.homePlace).toMatchObject({ id: 'pin-home', name: 'My home', kind: 'home', location: HOME.location });
    expect(me.workPlace).toMatchObject({ name: 'Office', kind: 'work' });
    expect(me.altNames).toEqual({ ar: 'نور' });
    // An empty patch changes nothing; null removes a place.
    expect((await call<Me>({})).homePlace).toBeDefined();
    me = await call<Me>({ homePlace: null });
    expect(me.homePlace).toBeUndefined();
    expect(me.workPlace).toBeDefined();
  });

  it('refuses invalid values with the field name', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const call = (patch: unknown) => sara.client.call('profile.updateMe', patch);
    const short = await expectServiceError(call({ displayName: ' N ' }), 'invalid_input');
    expect(short.details).toMatchObject({ field: 'displayName' });
    await expectServiceError(call({ languages: [] }), 'invalid_input');
    await expectServiceError(call({ avatarUrl: 'javascript:alert(1)' }), 'invalid_input');
    await expectServiceError(call({ workPlace: { ...HOME, location: { latitude: 33.3, longitude: 181 } } }), 'invalid_input');
    // Places must be inside Iraq (Kuwait City is not).
    const abroad = await expectServiceError(
      call({ homePlace: { ...HOME, location: { latitude: 29.3759, longitude: 47.9774 } } }),
      'invalid_input',
    );
    expect(abroad.details).toMatchObject({ field: 'homePlace' });
    // Nothing of a refused patch was kept.
    expect((await sara.client.call<Me>('profile.getMe')).homePlace).toBeUndefined();
  });

  it('only changes what is whitelisted: id, phone and reputation in a patch are ignored', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const other = await api.signUp({ name: 'Ali Hassan' });
    const me = await sara.client.call<Me>('profile.updateMe', {
      displayName: 'Sara A',
      id: other.id,
      phone: other.phone,
      reputation: 9999,
    });
    expect(me).toMatchObject({ id: sara.id, phone: sara.phone, reputation: 0, displayName: 'Sara A' });
  });

  it('tells the user (me.updated) and keeps the avatar a small image', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await takeEvents(api);
    // The photo is kept by the server (test/avatars.test.ts): the answer is the server's own address.
    const me = await sara.client.call<Me>('profile.updateMe', { avatarUrl: PNG_PIXEL });
    expect(me.avatarUrl).toMatch(/^http:\/\/api\.test\/v1\/avatars\/[0-9a-f-]{36}$/);
    await expectServiceError(sara.client.call('profile.updateMe', { avatarUrl: 'https://example.com/a.png' }), 'invalid_input');
    expect((await readEvents(api, sara.id)).map((e) => e.ref)).toEqual([{ type: 'me.updated' }]);
    expect((await sara.client.call<Me>('profile.updateMe', { avatarUrl: null })).avatarUrl).toBeUndefined();
    const big = `data:image/png;base64,${'A'.repeat(LIMITS.dataUriMax)}`;
    await expectServiceError(sara.client.call('profile.updateMe', { avatarUrl: big }), 'invalid_input');
  });
});

describe('profile.updateMe: broken pictures', () => {
  it('counts every refused picture towards the avatar limit (the hit survives the error)', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const broken = 'data:image/png;base64,AAAA';
    const codes: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      try {
        await sara.client.call('profile.updateMe', { avatarUrl: broken });
        codes.push('ok');
      } catch (e) {
        codes.push((e as { code: string }).code);
      }
    }
    expect(codes.slice(0, 20)).toEqual(Array(20).fill('invalid_input'));
    expect(codes.slice(20)).toEqual(Array(5).fill('rate_limited'));
    expect(await api.db`select 1 from app.rate_hits where key = ${`avatar:${sara.id}`}`).toHaveLength(20);
  });

  it('writes nothing else of the patch when the picture is refused, and a good picture still counts once', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await expectServiceError(
      sara.client.call('profile.updateMe', { displayName: 'Changed Name', avatarUrl: 'data:image/png;base64,AAAA' }),
      'invalid_input',
    );
    expect((await sara.client.call<Me>('profile.getMe')).displayName).toBe('Sara Ahmed');
    await sara.client.call('profile.updateMe', { displayName: 'Changed Name', avatarUrl: PNG_PIXEL });
    expect(await api.db`select 1 from app.rate_hits where key = ${`avatar:${sara.id}`}`).toHaveLength(2);
  });
});

describe('profile.block / unblock / listBlocked', () => {
  it('blocks and unblocks people, never myself, and answers not_found for strangers', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const noor = await api.signUp({ name: 'Noor Karim' });
    await sara.client.call('profile.block', ali.id);
    await sara.client.call('profile.block', ali.id);
    api.clock.advance(1000);
    await sara.client.call('profile.block', noor.id);
    expect((await sara.client.call<PublicProfile[]>('profile.listBlocked')).map((p) => p.id)).toEqual([noor.id, ali.id]);
    // Blocks are one-directional in the list: Ali does not see that Sara blocked him.
    expect(await ali.client.call('profile.listBlocked')).toEqual([]);

    const self = await expectServiceError(sara.client.call('profile.block', sara.id), 'invalid_input');
    expect(self.details).toMatchObject({ field: 'userId' });
    await expectServiceError(sara.client.call('profile.block', crypto.randomUUID()), 'not_found');
    await expectServiceError(sara.client.call('profile.block', 'usr-nobody'), 'not_found');

    await sara.client.call('profile.unblock', ali.id);
    await sara.client.call('profile.unblock', crypto.randomUUID());
    expect((await sara.client.call<PublicProfile[]>('profile.listBlocked')).map((p) => p.id)).toEqual([noor.id]);
  });

  it('lists only public profiles (no phone, no places)', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await ali.client.call('profile.updateMe', { homePlace: HOME });
    await sara.client.call('profile.block', ali.id);
    const text = JSON.stringify(await sara.client.call('profile.listBlocked'));
    expect(text).toContain('Ali Hassan');
    expect(text).not.toContain(ali.phone);
    expect(text).not.toContain('33.3001');
  });

  it('accepts the opaque reporter handle of a report and refuses a removed report\'s handle', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await insertUser(api, { displayName: 'Ali Hassan' });
    const reportId = await insertReport(api, ali.id);
    const [report] = await sara.client.call<HazardReport[]>('reports.listNear', { latitude: 33.2983, longitude: 44.4209 }, 2000);
    expect(report.id).toBe(reportId);
    expect(report.reporter.id).toBe(`reporter:${reportId}`);
    expect(JSON.stringify(report)).not.toContain(ali.id);

    await sara.client.call('profile.block', report.reporter.id);
    // A block made through a report is only a mute: the list shows an opaque entry, never the reporter's id or name.
    const blocked = await sara.client.call<PublicProfile[]>('profile.listBlocked');
    expect(blocked.map((p) => p.id)).toEqual([`reporter:${reportId}`]);
    expect(blocked[0]).toMatchObject({ displayName: 'Ali H.', avatarColor: report.reporter.avatarColor });
    expect(JSON.stringify(blocked)).not.toContain(ali.id);
    expect(JSON.stringify(blocked)).not.toContain('Hassan');
    expect(await sara.client.call<HazardReport[]>('reports.listNear', { latitude: 33.2983, longitude: 44.4209 }, 2000)).toEqual([]);
    // Nothing else changes for the muted person: their profile still answers.
    await expect(sara.client.call('profile.getPublicProfile', ali.id)).resolves.toMatchObject({ id: ali.id, displayName: 'Ali Hassan' });

    await expectServiceError(sara.client.call('profile.block', 'reporter:not-a-uuid'), 'not_found');
    await expectServiceError(sara.client.call('profile.block', `reporter:${crypto.randomUUID()}`), 'not_found');
    const removed = await insertReport(api, ali.id, { removedAt: api.clock.iso(), removedReason: 'moderator' });
    await expectServiceError(sara.client.call('profile.block', `reporter:${removed}`), 'not_found');
    await expectServiceError(sara.client.call('profile.reportUser', `reporter:${removed}`, 'scam'), 'not_found');
  });

  it('hides the blocked person both ways, and their reports too', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const reportId = await insertReport(api, ali.id);
    const near = { latitude: 33.2983, longitude: 44.4209 };
    expect((await sara.client.call<HazardReport[]>('reports.listNear', near, 2000)).map((r) => r.id)).toEqual([reportId]);
    // Ali blocks Sara: Sara no longer sees his report either.
    await ali.client.call('profile.block', sara.id);
    expect(await sara.client.call<HazardReport[]>('reports.listNear', near, 2000)).toEqual([]);
    await ali.client.call('profile.unblock', sara.id);
    expect((await sara.client.call<HazardReport[]>('reports.listNear', near, 2000)).map((r) => r.id)).toEqual([reportId]);
  });
});

describe('profile.reportUser', () => {
  it('stores a moderation report with a reason and sanitised details', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await takeEvents(api);
    await sara.client.call('profile.reportUser', ali.id, 'unsafe_driving', `  Drove   fast‮${'!'.repeat(600)}`);
    const rows = await api.db<{ reporter_id: string; target_id: string; reason: string; details: string; status: string }[]>`
      select reporter_id, target_id, reason, details, status from app.user_reports`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reporter_id: sara.id, target_id: ali.id, reason: 'unsafe_driving', status: 'open' });
    expect(rows[0].details.startsWith('Drove fast!')).toBe(true);
    expect(rows[0].details).toHaveLength(LIMITS.reportDetails);
    // Ali is not told.
    expect(await readEvents(api, ali.id)).toEqual([]);
  });

  it('validates the reason, the target and refuses reporting myself', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const reason = await expectServiceError(sara.client.call('profile.reportUser', ali.id, 'rude'), 'invalid_input');
    expect(reason.details).toMatchObject({ field: 'reason' });
    const self = await expectServiceError(sara.client.call('profile.reportUser', sara.id, 'other'), 'invalid_input');
    expect(self.details).toMatchObject({ field: 'userId' });
    await expectServiceError(sara.client.call('profile.reportUser', crypto.randomUUID(), 'other'), 'not_found');
    await expectServiceError(sara.client.call('profile.reportUser', 'usr-nobody', 'other'), 'not_found');
    expect(await api.db`select 1 from app.user_reports`).toHaveLength(0);
  });

  it('takes 10 reports an hour and says when to retry', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    for (let i = 0; i < 10; i += 1) await sara.client.call('profile.reportUser', ali.id, 'other');
    const limited = await expectServiceError(sara.client.call('profile.reportUser', ali.id, 'scam'), 'rate_limited');
    expect(limited.retryAfterS).toBe(3600);
    expect(await api.db`select 1 from app.user_reports`).toHaveLength(10);
    api.clock.advance(3_600_000);
    await sara.client.call('profile.reportUser', ali.id, 'scam');
    expect(await api.db`select 1 from app.user_reports`).toHaveLength(11);
  });

  it('works for a blocked person too (a report is not a conversation)', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await insertBlock(api, ali.id, sara.id);
    await sara.client.call('profile.reportUser', ali.id, 'harassment', 'He keeps writing');
    expect(await api.db`select 1 from app.user_reports`).toHaveLength(1);
  });
});
