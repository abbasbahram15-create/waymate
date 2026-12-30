import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

/** The app's shared code (`@/…` = `../src/…`): validation, privacy rules, contracts. */
const appSrc = fileURLToPath(new URL('../src/', import.meta.url));

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: appSrc }],
  },
  define: {
    __DEV__: 'false',
  },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/env.ts'],
    globalSetup: ['test/global-setup.ts'],
    // Each test file gets its own database (cloned from a migrated template), so files run in parallel.
    pool: 'forks',
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
