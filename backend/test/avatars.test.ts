/**
 * Profile photos (backend/src/core/avatars.ts): checked, stripped of metadata, stored by the server and served
 * from `GET /v1/avatars/<id>`. Pictures are built by hand, byte by byte, so every test can see what is in them.
 */
import type { Me, PublicProfile } from '@/services/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { avatarPublicUrl, parseAvatarDataUri, stripJpeg, stripPng } from '../src/core/avatars';
import { createTestBackend, expectServiceError, type TestBackend, type TestUser, THURSDAY_NOON } from './harness';

// --- hand-made pictures -------------------------------------------------------------------------

const bytesOf = (...parts: (number[] | Uint8Array | string)[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [...p])));

const jpegSegment = (marker: number, payload: Uint8Array | string): Uint8Array => {
  const body = typeof payload === 'string' ? bytesOf(payload) : payload;
  return bytesOf([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff], body);
};

const SOI = bytesOf([0xff, 0xd8]);
const EOI = bytesOf([0xff, 0xd9]);
const JFIF = jpegSegment(0xe0, bytesOf('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const EXIF = jpegSegment(0xe1, bytesOf('Exif\0\0', 'GPS-33.3128N-44.3615E'));
const XMP = jpegSegment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>home</x:xmpmeta>');
const ICC = jpegSegment(0xe2, 'ICC_PROFILE\0\0');
const ADOBE = jpegSegment(0xee, bytesOf('Adobe\0', [0, 100, 0, 0, 0, 0, 1]));
const COMMENT = jpegSegment(0xfe, 'taken at my house');
const TABLES = jpegSegment(0xdb, new Uint8Array(65).fill(7));
const FRAME = jpegSegment(0xc0, bytesOf([8, 0, 8, 0, 8, 1, 1, 0x11, 0]));
const SCAN_HEADER = jpegSegment(0xda, bytesOf([1, 1, 0, 0, 0x3f, 0]));
/** Entropy-coded data may hold marker-like bytes (FF 00 is a stuffed FF); the stripper never looks inside it. */
const SCAN_DATA = bytesOf([0x12, 0xff, 0x00, 0xe1, 0xff, 0x00, 0x34, 0x56]);

function jpeg(...segments: Uint8Array[]): Uint8Array {
  return bytesOf(SOI, ...segments, SCAN_HEADER, SCAN_DATA, EOI);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

function pngChunk(type: string, data: Uint8Array | number[] = []): Uint8Array {
  const body = bytesOf(type, data);
  return bytesOf(u32(data.length), body, u32(crc32(body)));
}

const PNG_SIGNATURE = bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR = pngChunk('IHDR', [...u32(1), ...u32(1), 8, 2, 0, 0, 0]);
const IDAT = pngChunk('IDAT', [0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0, 0, 0, 4, 0, 1]);
const IEND = pngChunk('IEND');
const PHYS = pngChunk('pHYs', [...u32(2835), ...u32(2835), 1]);
const TEXT = pngChunk('tEXt', bytesOf('Comment\0', 'GPS 33.3128 44.3615'));
const ITXT = pngChunk('iTXt', bytesOf('XML:com.adobe.xmp\0\0\0\0\0', '<home/>'));
const EXIF_PNG = pngChunk('eXIf', bytesOf('MM\0*', 'GPS'));
const TIME = pngChunk('tIME', [0x07, 0xea, 12, 14, 9, 30, 0]);
const GAMA = pngChunk('gAMA', u32(45455));

const png = (...chunks: Uint8Array[]) => bytesOf(PNG_SIGNATURE, IHDR, ...chunks, IDAT, IEND);

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const jpegUri = (bytes: Uint8Array) => `data:image/jpeg;base64,${base64(bytes)}`;
const pngUri = (bytes: Uint8Array) => `data:image/png;base64,${base64(bytes)}`;
const contains = (haystack: Uint8Array, needle: string) => Buffer.from(haystack).includes(needle);

// --- the server --------------------------------------------------------------------------------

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

const setAvatar = (user: TestUser, avatarUrl: string | null) => user.client.call<Me>('profile.updateMe', { avatarUrl });
const idOfUrl = (url: string | undefined) => url?.split('/').pop() ?? '';

async function storedRows(userId: string) {
  return api.db<{ id: string; mime: string; bytes: Uint8Array }[]>`select id, mime, bytes from app.avatars where user_id = ${userId}::uuid`;
}

async function expectUnsupported(promise: Promise<unknown>) {
  const error = await expectServiceError(promise, 'invalid_input');
  expect(error.details).toMatchObject({ field: 'avatarUrl', issues: ['unsupported'] });
}

describe('profile photo: stored without metadata and served by the server', () => {
  it('stores a JPEG without its EXIF segment and serves it with the safe headers', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const original = jpeg(JFIF, EXIF, XMP, ICC, COMMENT, ADOBE, TABLES, FRAME);
    const me = await setAvatar(sara, jpegUri(original));

    const id = idOfUrl(me.avatarUrl);
    expect(me.avatarUrl).toBe(`http://api.test/v1/avatars/${id}`);
    expect(await api.db`select avatar_url from app.users where id = ${sara.id}::uuid`).toEqual([{ avatar_url: `avatar:${id}` }]);

    // No sign-in needed: image tags cannot send a token.
    const response = await api.fetch(`/v1/avatars/${id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('cross-origin');

    const served = new Uint8Array(await response.arrayBuffer());
    // APP0, APP14 and the picture's own segments stay; EXIF, XMP, ICC and the comment go; the scan is untouched.
    expect(served).toEqual(jpeg(JFIF, ADOBE, TABLES, FRAME));
    for (const secret of ['Exif', 'GPS-33', 'xmpmeta', 'ICC_PROFILE', 'my house']) expect(contains(served, secret)).toBe(false);
    const [row] = await storedRows(sara.id);
    expect(new Uint8Array(row.bytes)).toEqual(served);
    expect(row.mime).toBe('image/jpeg');
  });

  it('stores a PNG without its text, EXIF and time chunks', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const original = bytesOf(PNG_SIGNATURE, IHDR, GAMA, TEXT, ITXT, EXIF_PNG, TIME, PHYS, IDAT, IEND, 'trailing secret');
    const me = await setAvatar(sara, pngUri(original));
    const response = await api.fetch(`/v1/avatars/${idOfUrl(me.avatarUrl)}`);
    expect(response.headers.get('content-type')).toBe('image/png');
    const served = new Uint8Array(await response.arrayBuffer());
    expect(served).toEqual(bytesOf(PNG_SIGNATURE, IHDR, GAMA, PHYS, IDAT, IEND));
    for (const secret of ['GPS', 'Comment', 'xmp', 'trailing']) expect(contains(served, secret)).toBe(false);
  });

  it('refuses a picture whose bytes do not match the declared type, and bytes that are no picture', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await expectUnsupported(setAvatar(sara, pngUri(jpeg(JFIF, FRAME)))); // declared PNG, bytes are JPEG
    await expectUnsupported(setAvatar(sara, jpegUri(png()))); // declared JPEG, bytes are PNG
    await expectUnsupported(setAvatar(sara, jpegUri(Uint8Array.from({ length: 400 }, (_, i) => (i * 37 + 11) % 251))));
    await expectUnsupported(setAvatar(sara, 'data:image/jpeg;base64,not base64 at all!'));
    await expectUnsupported(setAvatar(sara, 'data:image/webp;base64,UklGRhYAAABXRUJQVlA4TAoAAAAvAAAAAAfQ'));
    expect(await storedRows(sara.id)).toHaveLength(0);
  });

  it('refuses addresses: https, file, content and the rest never become a photo', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    for (const url of ['https://tracker.example/pixel.png', 'file:///data/user/0/a.jpg', 'content://media/1', 'javascript:alert(1)', 'http://api.test/v1/avatars/nope', '']) {
      await expectUnsupported(setAvatar(sara, url));
    }
    expect((await sara.client.call<Me>('profile.getMe')).avatarUrl).toBeUndefined();
  });

  it('refuses a picture that is too big', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const huge = jpegUri(bytesOf(SOI, JFIF, SCAN_HEADER, new Uint8Array(226_000).fill(1)));
    const error = await expectServiceError(setAvatar(sara, huge), 'invalid_input');
    expect(error.details).toMatchObject({ field: 'avatarUrl', issues: ['too_big'] });
    expect(await storedRows(sara.id)).toHaveLength(0);
  });

  it('removes the photo with null: the row is gone and the old address answers 404', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const id = idOfUrl((await setAvatar(sara, jpegUri(jpeg(JFIF, FRAME)))).avatarUrl);
    expect((await api.fetch(`/v1/avatars/${id}`)).status).toBe(200);

    const me = await setAvatar(sara, null);
    expect(me.avatarUrl).toBeUndefined();
    expect(await storedRows(sara.id)).toHaveLength(0);
    const gone = await api.fetch(`/v1/avatars/${id}`);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('sending the current address back changes nothing; leaving the field out changes nothing', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const first = await setAvatar(sara, jpegUri(jpeg(JFIF, FRAME)));
    const again = await setAvatar(sara, first.avatarUrl ?? '');
    expect(again.avatarUrl).toBe(first.avatarUrl);
    expect((await sara.client.call<Me>('profile.updateMe', { displayName: 'Sara A' })).avatarUrl).toBe(first.avatarUrl);
    const rows = await storedRows(sara.id);
    expect(rows.map((r) => r.id)).toEqual([idOfUrl(first.avatarUrl)]);
    // Someone else's address is just an address.
    const ali = await api.signUp({ name: 'Ali Hassan' });
    await expectUnsupported(setAvatar(ali, first.avatarUrl ?? ''));
  });

  it('a new photo gets a new id and the old one is deleted', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const oldId = idOfUrl((await setAvatar(sara, jpegUri(jpeg(JFIF, FRAME)))).avatarUrl);
    const newId = idOfUrl((await setAvatar(sara, pngUri(png()))).avatarUrl);
    expect(newId).not.toBe(oldId);
    expect((await storedRows(sara.id)).map((r) => r.id)).toEqual([newId]);
    expect((await api.fetch(`/v1/avatars/${oldId}`)).status).toBe(404);
    expect((await api.fetch(`/v1/avatars/${newId}`)).status).toBe(200);
  });

  it("other people's phones get the server's address in the public profile", async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const ali = await api.signUp({ name: 'Ali Hassan' });
    const me = await setAvatar(sara, jpegUri(jpeg(JFIF, EXIF, FRAME)));
    const profile = await ali.client.call<PublicProfile>('profile.getPublicProfile', sara.id);
    expect(profile.avatarUrl).toBe(`http://api.test/v1/avatars/${idOfUrl(me.avatarUrl)}`);
    expect(profile.avatarUrl).toBe(me.avatarUrl);
  });

  it('an old stored value that is not ours shows no photo', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    await api.db`update app.users set avatar_url = 'https://old.example/a.jpg' where id = ${sara.id}::uuid`;
    expect((await sara.client.call<Me>('profile.getMe')).avatarUrl).toBeUndefined();
  });

  it('account deletion removes the photo', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    const id = idOfUrl((await setAvatar(sara, jpegUri(jpeg(JFIF, FRAME)))).avatarUrl);
    await sara.client.call('auth.deleteAccount');
    expect(await storedRows(sara.id)).toHaveLength(0);
    expect((await api.fetch(`/v1/avatars/${id}`)).status).toBe(404);
  });

  it('answers 404 for unknown and malformed ids', async () => {
    for (const path of ['/v1/avatars/00000000-0000-4000-8000-000000000000', '/v1/avatars/not-an-id', '/v1/avatars/%E0%A4%A', '/v1/avatars/']) {
      const response = await api.fetch(path);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: 'not_found' } });
    }
  });

  it('allows 20 new photos a day; the 21st is rate_limited', async () => {
    const sara = await api.signUp({ name: 'Sara Ahmed' });
    for (let i = 0; i < 20; i += 1) await setAvatar(sara, i % 2 ? pngUri(png()) : jpegUri(jpeg(JFIF, FRAME)));
    const error = await expectServiceError(setAvatar(sara, jpegUri(jpeg(JFIF, FRAME))), 'rate_limited');
    expect(error.retryAfterS).toBeGreaterThan(0);
    // The refused photo changed nothing; removing a photo and sending the current address are not new photos.
    expect(await storedRows(sara.id)).toHaveLength(1);
    expect((await setAvatar(sara, null)).avatarUrl).toBeUndefined();
  });
});

describe('avatars.ts', () => {
  it('reads the prefix in any case, jpg as jpeg, and ignores ASCII whitespace inside the base64', () => {
    const original = jpeg(JFIF, EXIF, FRAME);
    const text = base64(original);
    const spaced = `${text.slice(0, 10)}\r\n ${text.slice(10, 30)}\t${text.slice(30)}\n`;
    for (const prefix of ['data:image/jpeg;base64,', 'DATA:IMAGE/JPG;BASE64,', 'Data:Image/Jpeg;Base64,']) {
      const parsed = parseAvatarDataUri(prefix + spaced);
      expect(parsed.mime).toBe('image/jpeg');
      expect(parsed.bytes).toEqual(jpeg(JFIF, FRAME));
    }
    expect(parseAvatarDataUri(`DATA:image/PNG;base64,${base64(png(TEXT))}`).mime).toBe('image/png');
  });

  it('refuses broken base64 and anything over 225000 bytes before decoding it', () => {
    const text = base64(jpeg(JFIF, FRAME));
    expect(() => parseAvatarDataUri(`data:image/jpeg;base64,${text.slice(0, -1)}`)).toThrow(); // padding missing
    expect(() => parseAvatarDataUri(`data:image/jpeg;base64,${text}$$`)).toThrow();
    expect(() => parseAvatarDataUri(`data:image/jpeg;base64,${text.slice(0, 8)}=${text.slice(8)}`)).toThrow();
    try {
      parseAvatarDataUri(`data:image/jpeg;base64,${'A'.repeat(300_004)}`);
      expect.unreachable();
    } catch (e) {
      expect((e as { details?: unknown }).details).toEqual({ field: 'avatarUrl', issues: ['too_big'] });
    }
    // Exactly 225000 bytes is still fine.
    const exact = bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, new Uint8Array(225_000 - 4 - JFIF.length - FRAME.length - SCAN_HEADER.length).fill(1), EOI);
    expect(exact.length).toBe(225_000);
    expect(parseAvatarDataUri(jpegUri(exact)).bytes).toEqual(exact);
  });

  it('refuses malformed JPEGs: a cut-off segment, a bad length, no scan, stray bytes', () => {
    expect(() => stripJpeg(bytesOf(SOI, JFIF.subarray(0, 8)))).toThrow(); // segment runs past the end
    expect(() => stripJpeg(bytesOf(SOI, [0xff, 0xe1, 0x00, 0x01, 0, 0], SCAN_HEADER, SCAN_DATA))).toThrow(); // length 1 is impossible
    expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME, EOI))).toThrow(); // ends without a scan
    expect(() => stripJpeg(bytesOf(SOI, JFIF, [0x12, 0x34, 0x56], SCAN_HEADER))).toThrow(); // bytes where a marker belongs
    expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME))).toThrow();
    expect(() => stripJpeg(bytesOf([0xff, 0xd8], [0xff]))).toThrow();
    // Fill bytes before a marker are fine and dropped.
    expect(stripJpeg(bytesOf(SOI, [0xff, 0xff], JFIF, FRAME, SCAN_HEADER, SCAN_DATA, EOI))).toEqual(jpeg(JFIF, FRAME));
    expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, SCAN_DATA))).toThrow(); // no EOI
    expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, SCAN_DATA, [0xff]))).toThrow(); // cut off inside a marker
  });

  describe('JPEG: nothing but the picture survives the scan', () => {
    /** Entropy data with a stuffed FF, a restart marker and fill bytes before the end marker. */
    const RESTART_DATA = bytesOf([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0x00, 0xff, 0xd7, 0x78, 0xff, 0xff]);
    const DHT = jpegSegment(0xc4, new Uint8Array(20).fill(3));
    const DRI = jpegSegment(0xdd, bytesOf([0, 4]));
    const PROGRESSIVE_FRAME = jpegSegment(0xc2, bytesOf([8, 0, 8, 0, 8, 1, 1, 0x11, 0]));

    it('drops everything after the first EOI: a second picture with its own EXIF, an MPF trailer', () => {
      const original = bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, SCAN_DATA, EOI, jpeg(EXIF, FRAME), 'phone trailer GPS-33');
      expect(stripJpeg(original)).toEqual(jpeg(JFIF, FRAME));
    });

    it('drops an APP1 or comment between two progressive scans and keeps tables, restarts and the scan bytes', () => {
      const original = bytesOf(SOI, JFIF, TABLES, PROGRESSIVE_FRAME, DHT, SCAN_HEADER, RESTART_DATA, EXIF, COMMENT, DHT, DRI, SCAN_HEADER, SCAN_DATA, XMP, SCAN_HEADER, SCAN_DATA, EOI);
      const expected = bytesOf(SOI, JFIF, TABLES, PROGRESSIVE_FRAME, DHT, SCAN_HEADER, RESTART_DATA, DHT, DRI, SCAN_HEADER, SCAN_DATA, SCAN_HEADER, SCAN_DATA, EOI);
      const out = stripJpeg(original);
      expect(out).toEqual(expected);
      for (const secret of ['Exif', 'GPS-33', 'xmpmeta', 'my house']) expect(contains(out, secret)).toBe(false);
    });

    it('still removes header EXIF, and returns a normal baseline or progressive picture byte for byte', () => {
      expect(stripJpeg(jpeg(JFIF, EXIF, XMP, ICC, FRAME))).toEqual(jpeg(JFIF, FRAME));
      const baseline = bytesOf(SOI, JFIF, TABLES, FRAME, DHT, SCAN_HEADER, RESTART_DATA, EOI);
      expect(stripJpeg(baseline)).toEqual(baseline);
      const progressive = bytesOf(SOI, JFIF, TABLES, PROGRESSIVE_FRAME, DHT, SCAN_HEADER, SCAN_DATA, DHT, SCAN_HEADER, RESTART_DATA, EOI);
      expect(stripJpeg(progressive)).toEqual(progressive);
    });

    it('refuses other segments between scans (a second frame, a start of image) and a file that never ends', () => {
      expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, SCAN_DATA, FRAME, SCAN_HEADER, SCAN_DATA, EOI))).toThrow();
      expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, SCAN_DATA, SOI, EOI))).toThrow();
      expect(() => stripJpeg(bytesOf(SOI, JFIF, FRAME, SCAN_HEADER, SCAN_DATA, EXIF))).toThrow();
    });
  });

  describe('picture size', () => {
    const sizedFrame = (width: number, height: number, marker = 0xc0) =>
      jpegSegment(marker, bytesOf([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]));
    const sizedPng = (width: number, height: number) =>
      bytesOf(PNG_SIGNATURE, pngChunk('IHDR', [...u32(width), ...u32(height), 8, 6, 0, 0, 0]), IDAT, IEND);

    it('accepts 2048 x 2048 and refuses 0 or more than 2048 in either direction, in a JPEG', () => {
      expect(() => stripJpeg(jpeg(JFIF, sizedFrame(2048, 2048)))).not.toThrow();
      expect(() => stripJpeg(jpeg(JFIF, sizedFrame(2049, 100)))).toThrow();
      expect(() => stripJpeg(jpeg(JFIF, sizedFrame(100, 2049)))).toThrow();
      expect(() => stripJpeg(jpeg(JFIF, sizedFrame(0, 100)))).toThrow();
      expect(() => stripJpeg(jpeg(JFIF, sizedFrame(100, 0)))).toThrow();
      expect(() => stripJpeg(jpeg(JFIF, sizedFrame(65535, 65535)))).toThrow();
    });

    it('reads the size from every frame type, but not from DHT, JPG or DAC', () => {
      for (const marker of [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]) {
        expect(() => stripJpeg(jpeg(JFIF, sizedFrame(30000, 30000, marker)))).toThrow();
      }
      // Those three have other contents in the same bytes; they are not frames and say nothing about size.
      for (const marker of [0xc4, 0xc8, 0xcc]) {
        expect(() => stripJpeg(jpeg(JFIF, sizedFrame(30000, 30000, marker), FRAME))).not.toThrow();
      }
    });

    it('refuses a JPEG with no frame before its first scan, or with a cut-off frame', () => {
      expect(() => stripJpeg(bytesOf(SOI, JFIF, SCAN_HEADER, SCAN_DATA, EOI))).toThrow();
      expect(() => stripJpeg(jpeg(JFIF, jpegSegment(0xc0, bytesOf([8, 0, 8]))))).toThrow();
    });

    it('accepts 2048 x 2048 and refuses 0 or more than 2048 in a PNG: a 120-byte file cannot declare 30000 x 30000', () => {
      expect(() => stripPng(sizedPng(2048, 2048))).not.toThrow();
      expect(() => stripPng(sizedPng(2049, 1))).toThrow();
      expect(() => stripPng(sizedPng(1, 2049))).toThrow();
      expect(() => stripPng(sizedPng(0, 1))).toThrow();
      expect(() => stripPng(sizedPng(1, 0))).toThrow();
      expect(() => stripPng(sizedPng(0xffffffff, 1))).toThrow();
      const tiny = sizedPng(30000, 30000);
      expect(tiny.length).toBeLessThan(120);
      expect(() => parseAvatarDataUri(pngUri(tiny))).toThrow();
      expect(() => stripPng(bytesOf(PNG_SIGNATURE, pngChunk('IHDR', [0, 0, 0, 1]), IDAT, IEND))).toThrow(); // IHDR is 13 bytes
    });

    it('answers invalid_input "unsupported" through the profile call', async () => {
      const sara = await api.signUp({ name: 'Sara Ahmed' });
      await expectUnsupported(setAvatar(sara, pngUri(sizedPng(30000, 30000))));
      await expectUnsupported(setAvatar(sara, jpegUri(jpeg(JFIF, sizedFrame(30000, 30000)))));
      expect(await storedRows(sara.id)).toHaveLength(0);
    });
  });

  it('refuses malformed PNGs: a cut-off chunk, a bad length, no IEND, a wrong first chunk', () => {
    expect(() => stripPng(bytesOf(PNG_SIGNATURE, IHDR, IDAT.subarray(0, 15)))).toThrow();
    expect(() => stripPng(bytesOf(PNG_SIGNATURE, IHDR, [0xff, 0xff, 0xff, 0xff], 'IDAT', [0, 0, 0, 0]))).toThrow();
    expect(() => stripPng(bytesOf(PNG_SIGNATURE, IHDR, IDAT))).toThrow(); // no IEND
    expect(() => stripPng(bytesOf(PNG_SIGNATURE, IDAT, IEND))).toThrow(); // IHDR must come first
    expect(() => stripPng(bytesOf([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0], IHDR, IEND))).toThrow(); // wrong signature
  });

  it('turns `avatar:<uuid>` into the public address and nothing else', () => {
    const config = { publicUrl: 'https://api.example.com' };
    const id = '3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b';
    expect(avatarPublicUrl(config, `avatar:${id}`)).toBe(`https://api.example.com/v1/avatars/${id}`);
    expect(avatarPublicUrl(config, `avatar:${id.toUpperCase()}`)).toBe(`https://api.example.com/v1/avatars/${id}`);
    for (const stored of [null, undefined, '', 'https://old.example/a.jpg', 'avatar:', 'avatar:nope', `data:image/png;base64,AAAA`]) {
      expect(avatarPublicUrl(config, stored)).toBeUndefined();
    }
  });
});
