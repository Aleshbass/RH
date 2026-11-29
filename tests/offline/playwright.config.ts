import { defineConfig, devices } from '@playwright/test';

/**
 * Offline tests: a local production build with NEXT_PUBLIC_OFFLINE_MODE=on (production's setting;
 * pilot.offline.ts needs a "pilot" build instead), signed in through the Clerk DEVELOPMENT instance
 * against the isolated Convex test project (fake data only). Build and run with the same mode in the
 * environment. Offline steps stop the local website too: Playwright's offline switch doesn't cover
 * the service worker.
 *   NEXT_PUBLIC_OFFLINE_MODE=on pnpm build && pnpm start -p 3100
 *   NEXT_PUBLIC_OFFLINE_MODE=on pnpm test:offline
 * Needs in .env.local: CLERK_SECRET_KEY=sk_test_..., OFFLINE_TEST_PHYSIO_CLERK_ID,
 * OFFLINE_TEST_CLINIC_CLERK_ID, and the local test helper convex/testOnlyOffline.ts deployed to the
 * test project (never committed) to put the test accounts in or out of the pilot.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.offline\.ts/,
  globalSetup: './global-setup.ts',
  timeout: 480_000,
  // One retry: this machine's network is flaky; anything that only passes on retry is reported as "flaky"
  retries: 1,
  workers: 1,
  reporter: 'list',
  outputDir: '../../test-results/offline',
  use: {
    baseURL: 'http://localhost:3100',
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
});
