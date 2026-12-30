/**
 * Timers for the demo simulation (driver decisions, chat replies, presence drift, live trips).
 * They pause while the app is in the background and resume with the time they had left.
 */
import { logger } from '@/utils/logger';

interface Timer {
  /** When it fires, in `now()` milliseconds (while running). */
  due: number;
  /** Time left when paused. */
  remaining?: number;
  intervalMs?: number;
  fn: () => void;
  handle: ReturnType<typeof setTimeout> | null;
}

export class Scheduler {
  private readonly timers = new Map<number, Timer>();
  private nextId = 1;
  private paused = false;

  constructor(private readonly now: () => number = Date.now) {}

  /** Runs `fn` once after `ms`. Returns a cancel function. */
  after(ms: number, fn: () => void): () => void {
    return this.add({ due: this.now() + Math.max(0, ms), fn, handle: null });
  }

  /** Runs `fn` every `ms` (first run after `ms`). Returns a cancel function. */
  every(ms: number, fn: () => void): () => void {
    return this.add({ due: this.now() + ms, intervalMs: ms, fn, handle: null });
  }

  get pending(): number {
    return this.timers.size;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    const now = this.now();
    for (const timer of this.timers.values()) {
      if (timer.handle) clearTimeout(timer.handle);
      timer.handle = null;
      timer.remaining = Math.max(0, timer.due - now);
    }
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    const now = this.now();
    for (const [id, timer] of this.timers) {
      timer.due = now + (timer.remaining ?? 0);
      timer.remaining = undefined;
      this.arm(id, timer);
    }
  }

  clear(): void {
    for (const timer of this.timers.values()) if (timer.handle) clearTimeout(timer.handle);
    this.timers.clear();
  }

  private add(timer: Timer): () => void {
    const id = this.nextId++;
    this.timers.set(id, timer);
    if (this.paused) timer.remaining = Math.max(0, timer.due - this.now());
    else this.arm(id, timer);
    return () => {
      const t = this.timers.get(id);
      if (t?.handle) clearTimeout(t.handle);
      this.timers.delete(id);
    };
  }

  private arm(id: number, timer: Timer): void {
    timer.handle = setTimeout(() => this.fire(id), Math.max(0, timer.due - this.now()));
  }

  private fire(id: number): void {
    const timer = this.timers.get(id);
    if (!timer) return;
    timer.handle = null;
    if (timer.intervalMs !== undefined) {
      timer.due = this.now() + timer.intervalMs;
      this.arm(id, timer);
    } else {
      this.timers.delete(id);
    }
    try {
      timer.fn();
    } catch (e) {
      logger.warn('demo simulation step failed', e);
    }
  }
}
