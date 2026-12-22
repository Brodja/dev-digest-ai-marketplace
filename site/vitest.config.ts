import { defineConfig } from 'vitest/config';

// Tests are *.spec.ts, so that `node --test` in the root of the repository does not pick them up.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
