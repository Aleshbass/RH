import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// Rehabify Care guided check (build prompt P7), on the public demo: synthetic data only, no one is
// alerted, demo sessions are deleted after a day. Runs on a throttled phone-sized screen and walks
// the fallback ladder: no clip (text card), a clip that fails, a clip that never starts, offline
// answers kept and sent later, and the urgent screen with no network at all.
// Needs the draft pathway on the deployment (npx convex run carePathways:seedLowBackDraftInternal).

// Opt-in, so the production smoke job doesn't depend on a pathway being on the deployment:
//   CARE_E2E=1 PLAYWRIGHT_BASE_URL=https://physioaroundme.com pnpm exec playwright test tests/care-session.spec.ts
// In CI: run the CI workflow by hand with "care_e2e" ticked.
test.skip(!process.env.CARE_E2E, 'Set CARE_E2E=1 to run the Rehabify Care check end to end');

test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

async function throttle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  // About "Slow 4G": 150 ms latency, 1.6 Mbps down, 750 kbps up
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
}

async function startDemo(page: Page) {
  await page.goto('/care/demo');
  // Nothing may cover the check or its safety controls: no cookie banner, no site header
  await expect(page.getByRole('region', { name: 'Cookie choices' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign In' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start the demo' }).click();
  await page.waitForURL(/\/care\/session/, { timeout: 30_000 });
  await expect(page.getByText('Demo. Not medical advice.')).toBeVisible();
  await page.getByRole('button', { name: /start my check/i }).click();
}

const sheetHeading = (page: Page, text: RegExp) => page.getByRole('heading', { level: 2, name: text });

/** Makes every question come with a clip at `url` (the real demo has no clips yet). */
async function injectClip(context: BrowserContext, url: string) {
  await context.route(/\/api\/care\/(check|check-start|answer)$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    if (body && body.node) body.clip = { playbackUrl: url, thumbnailUrl: null, durationSec: null, placeholder: true };
    await route.fulfill({ response, json: body });
  });
}

test('the demo check runs end to end on a slow phone connection, with answers kept while offline', async ({ page, context }) => {
  await throttle(page);
  await startDemo(page);

  // Always there: a person and urgent help
  await expect(page.getByRole('button', { name: /talk to a person/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /urgent help/i })).toBeVisible();

  // No clip yet: the text card and the question, straight away
  await expect(sheetHeading(page, /I'm Joy, Rehabify's AI guide/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Step 1 of 4: Safety questions')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(sheetHeading(page, /Do any of these apply/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('checkbox', { name: 'None of these' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByRole('button', { name: 'Lower back only' }).click({ timeout: 30_000 });

  // "Change my last answer"
  await expect(sheetHeading(page, /How long have you had this pain/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /change my last answer/i }).click();
  await expect(sheetHeading(page, /Where is your pain/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Lower back only' }).click();

  // Offline: the answer is kept and sent when the connection comes back
  await expect(sheetHeading(page, /How long have you had this pain/)).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Less than 6 weeks' }).click();
  await expect(page.getByText(/your answer is saved and will be sent/i)).toBeVisible();
  await context.setOffline(false);

  await expect(page.getByRole('radio', { name: /^3 out of 10/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('radio', { name: /^3 out of 10/ }).click();
  await page.getByRole('button', { name: /continue with 3/i }).click();
  await page.getByRole('button', { name: 'I can do my usual activities' }).click({ timeout: 30_000 });
  await expect(sheetHeading(page, /in a leg/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('checkbox', { name: 'None of these' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'I did it comfortably' }).click({ timeout: 30_000 });

  await expect(page.getByRole('heading', { name: 'Your exercise plan' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /talk to a person/i })).toBeVisible();
});

test('a clip that fails, or never starts, falls back to the text card with the same answers', async ({ page, context }) => {
  // The first question's clip can't load at all
  await context.route('**/care-e2e-broken.m3u8', (route) => route.abort());
  // The second's never answers (the 8-second start limit)
  await context.route('**/care-e2e-stalled.m3u8', () => undefined);
  let clip = 'https://physioaroundme.com/care-e2e-broken.m3u8';
  await context.route(/\/api\/care\/(check|check-start|answer)$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    if (body && body.node) body.clip = { playbackUrl: clip, thumbnailUrl: null, durationSec: null, placeholder: true };
    await route.fulfill({ response, json: body });
  });
  await startDemo(page);

  await expect(page.getByRole('button', { name: /video didn.t load/i })).toBeVisible({ timeout: 30_000 });
  await expect(sheetHeading(page, /I'm Joy, Rehabify's AI guide/)).toBeVisible();
  clip = 'https://physioaroundme.com/care-e2e-stalled.m3u8';
  await page.getByRole('button', { name: 'Continue' }).click();

  // Loading, then (after 8 s with nothing) the next question as a text card. Wait for the new
  // question first: the previous question's card is still on screen while the answer is sent.
  await expect(sheetHeading(page, /Do any of these apply/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /video didn.t load/i })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'None of these' })).toBeVisible();
});

test('urgent help shows at once, even with no connection, and asks nothing more', async ({ page, context }) => {
  await injectClip(context, 'https://physioaroundme.com/care-e2e-broken.m3u8');
  await context.route('**/care-e2e-broken.m3u8', (route) => route.abort());
  await startDemo(page);
  await expect(sheetHeading(page, /I'm Joy/)).toBeVisible({ timeout: 30_000 });

  await context.setOffline(true);
  await page.getByRole('button', { name: /urgent help/i }).click();
  await expect(page.getByRole('heading', { name: 'Get medical help now' })).toBeVisible();
  await expect(page.getByRole('link', { name: /call rehabify on 0806 152 5811/i })).toHaveAttribute('href', /^tel:/);
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByText(/no one is told in a demo/i)).toBeVisible();
});
