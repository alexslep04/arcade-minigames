import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // The heavy tests in the real arcade can pass the default 5 s on a busy machine.
    testTimeout: 20_000,
  },
});
