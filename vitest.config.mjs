// Runs every package's tests in one Vitest process with one shared configuration.
// `pnpm --filter <pkg> test` still runs a single package on its own.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{apps,packages}/*/src/**/*.test.ts', 'eval/src/**/*.test.ts'],
    // The PGlite (in-process Postgres) suites keep CPUs busy; under that load another
    // file's first request (Fastify compiling its schemas) can take over 5 s. Real hangs
    // still fail, just after 20 s instead of 5.
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
