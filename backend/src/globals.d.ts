/**
 * `__DEV__` is React Native's development flag. Shared app code reads it (`src/config/app.ts`); the server
 * defines it as false (`src/env.ts`, and `define` in vitest.config.ts).
 */
declare global {
  const __DEV__: boolean;
}

export {};
