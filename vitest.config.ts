import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'web/src/**/*.test.ts', '*.test.ts'],
    // The end-to-end suites read real-time pacing, so they run only through
    // `vitest.e2e.config.ts`, whose timed project films them alone. Collected
    // here they would join this parallel pool on every full-suite run.
    exclude: [...configDefaults.exclude, '**/*.e2e.test.ts'],
    globalSetup: ['./vitest.global-setup.ts'],
    setupFiles: ['./vitest.setup.ts'],
    // One suite's spawn tests need headroom the machine lock cannot provide, since it cannot see
    // ambient load and vitest's default fills a 32-core box. CI runs one suite per runner, so it keeps the default.
    maxWorkers: process.env.CI === 'true' ? undefined : '50%',
    // GitHub sometimes lends a machine about 6.5 times slower than usual, which
    // fails sound tests at Vitest's 5 second default. A local run keeps that default.
    testTimeout: process.env.CI === 'true' ? 30_000 : undefined,
  },
})
