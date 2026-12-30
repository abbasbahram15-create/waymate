/**
 * Sliding-window rate limiter (in memory). Used by the mock backend exactly as the real server will
 * limit requests (SPEC §7.4). Rejected attempts are not recorded, so hammering a button does not
 * extend the wait.
 */

export interface RateRule {
  limit: number;
  windowMs: number;
}

export type RateResult = { ok: true } | { ok: false; retryAfterS: number };

export interface RateLimiter {
  /** Records a hit when allowed. */
  hit(key: string, now?: number): RateResult;
  /** Same answer as `hit` without recording anything. */
  check(key: string, now?: number): RateResult;
  /** Gives back the latest recorded hit (e.g. the action was undone right away). */
  refund(key: string): void;
  reset(key?: string): void;
}

export function createRateLimiter(rules: readonly RateRule[]): RateLimiter {
  const longest = Math.max(0, ...rules.map((r) => r.windowMs));
  const hits = new Map<string, number[]>();

  function evaluate(key: string, now: number): RateResult {
    const list = (hits.get(key) ?? []).filter((t) => now - t < longest);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    let waitMs = 0;
    for (const rule of rules) {
      const inWindow = list.filter((t) => now - t < rule.windowMs);
      if (inWindow.length >= rule.limit) {
        // The oldest hit that must leave the window before one more fits.
        const oldest = inWindow[inWindow.length - rule.limit];
        waitMs = Math.max(waitMs, oldest + rule.windowMs - now);
      }
    }
    return waitMs > 0 ? { ok: false, retryAfterS: Math.max(1, Math.ceil(waitMs / 1000)) } : { ok: true };
  }

  return {
    hit(key, now = Date.now()) {
      const result = evaluate(key, now);
      if (result.ok) hits.set(key, [...(hits.get(key) ?? []), now]);
      return result;
    },
    check(key, now = Date.now()) {
      return evaluate(key, now);
    },
    refund(key) {
      const list = hits.get(key);
      if (!list?.length) return;
      const rest = list.slice(0, -1);
      if (rest.length) hits.set(key, rest);
      else hits.delete(key);
    },
    reset(key) {
      if (key === undefined) hits.clear();
      else hits.delete(key);
    },
  };
}
