import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('returns retryAfterS 20 at 10 s for 1 per 30 s', () => {
    const limiter = createRateLimiter([{ limit: 1, windowMs: 30_000 }]);
    expect(limiter.hit('u1', 0)).toEqual({ ok: true });
    expect(limiter.hit('u1', 10_000)).toEqual({ ok: false, retryAfterS: 20 });
    expect(limiter.hit('u1', 30_000)).toEqual({ ok: true });
  });

  it('applies every rule (1 / 30 s and 10 / hour)', () => {
    const limiter = createRateLimiter([
      { limit: 1, windowMs: 30_000 },
      { limit: 10, windowMs: 3_600_000 },
    ]);
    for (let i = 0; i < 10; i++) expect(limiter.hit('u1', i * 31_000).ok).toBe(true);
    const blocked = limiter.hit('u1', 10 * 31_000);
    expect(blocked.ok).toBe(false);
    // The first hit (t = 0) leaves the hour window at t = 3600 s.
    expect(blocked.ok === false && blocked.retryAfterS).toBe(3600 - 310);
    expect(limiter.hit('u1', 3_600_000).ok).toBe(true);
  });

  it('keeps keys independent and does not record rejected hits', () => {
    const limiter = createRateLimiter([{ limit: 2, windowMs: 60_000 }]);
    expect(limiter.hit('a', 0).ok).toBe(true);
    expect(limiter.hit('a', 1_000).ok).toBe(true);
    expect(limiter.hit('a', 2_000).ok).toBe(false);
    expect(limiter.hit('a', 3_000).ok).toBe(false);
    expect(limiter.hit('b', 3_000).ok).toBe(true);
    // Rejected hits did not extend the window: the first slot frees at 60 s.
    expect(limiter.hit('a', 60_000).ok).toBe(true);
  });

  it('can check without recording and refund the latest hit', () => {
    const limiter = createRateLimiter([{ limit: 1, windowMs: 30_000 }]);
    expect(limiter.check('u', 0).ok).toBe(true);
    expect(limiter.hit('u', 0).ok).toBe(true);
    expect(limiter.check('u', 1_000).ok).toBe(false);
    limiter.refund('u');
    expect(limiter.hit('u', 1_000).ok).toBe(true);
  });
});
