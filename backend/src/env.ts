/**
 * Runtime globals the shared app code expects. Import this module first in every server entry point.
 *
 * `src/config/app.ts` (shared with the app) reads React Native's `__DEV__` at import time; on the server it is
 * always false, so demo-only behaviour never switches on.
 */
const g = globalThis as { __DEV__?: boolean };
if (typeof g.__DEV__ === 'undefined') g.__DEV__ = false;

export {};
