import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test file builds a fresh in-process PostgreSQL (PGlite); give slow machines room.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
