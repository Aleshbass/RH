/**
 * Offline mode "on" (everyone): no PIN and no prompt, ever; offline use sets itself up on the first
 * online visit. Turned off on one phone, that phone keeps nothing and a save made offline is refused
 * at once, with the banner. A phone switched off on Rehabify's side wipes its copy at its next
 * check-in and gets ready again as a new phone. The "works without internet" news shows once per
 * account, with its picture.
 * Runs only against a build with NEXT_PUBLIC_OFFLINE_MODE=on (pilot.offline.ts covers "pilot").
 */
import { expect, test, type Page } from '@playwright/test';
import {
  PHYSIO_ID,
  ageOpenCopy,
  cacheNames,
  clearTestDevices,
  convexRunAs,
  noOfflinePrompt,
  offlineReady,
  offlineWrites,
  resetOfflineNews,
  seedTestPatient,
  signIn,
  skipTours,
  snoozeAppSetup,
  startWebsite,
  stopWebsite,
  storeCount,
  visitAndStore,
} from './helpers';

test.skip(process.env.NEXT_PUBLIC_OFFLINE_MODE !== 'on', 'Offline mode "on" only');

/** Offline use turned off on this phone in Settings (lib/pwa.ts), from the first page on. */
async function offOnThisPhone(page: Page) {
  await page.addInitScript(() => localStorage.setItem('rh_offline_off_here', '1'));
}

test('first visit: no PIN and no prompt; offline use sets itself up', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  // A real first visit (the app setup prompt may open as usual); only the tours count as seen
  await skipTours(page);
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  // Watched for 20 seconds: nothing about offline use ever asks anything
  for (let second = 0; second < 20; second++) {
    await noOfflinePrompt(page);
    await page.waitForTimeout(1_000);
  }
  await offlineReady(page);
  await expect(page.getByText(/without internet/i).filter({ visible: true })).toHaveCount(0);
});

test('the "works without internet" news: once per account, with its picture, then never again', async ({ page }) => {
  resetOfflineNews(PHYSIO_ID);
  await skipTours(page, { offlineNews: true });
  await page.addInitScript(() => localStorage.setItem('rh_app_setup_snoozed_until', String(Date.now() + 86_400_000)));
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  const news = page.getByRole('dialog', { name: 'Rehabify now works without internet' });
  await expect(news).toBeVisible({ timeout: 60_000 });
  // Its picture is drawn (not a broken image), above the physio's own words
  const picture = news.locator('svg[viewBox="0 0 480 270"]');
  await expect(picture).toBeVisible();
  expect((await picture.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  await expect(news.getByText('Your 30 most recent patients are ready before you lose signal')).toBeVisible();
  await news.getByRole('button', { name: 'Got it' }).click();
  await expect(news).toBeHidden();

  // Remembered for the account (any device), not just this phone
  await expect
    .poll(() => convexRunAs(PHYSIO_ID, 'featureIntros:hasSeen', { key: 'offline_launch_2026_12' }).trim(), { timeout: 30_000 })
    .toBe('true');
  await page.evaluate(() => localStorage.removeItem('rh_offline_news_seen'));
  await page.reload();
  await page.waitForTimeout(8_000);
  await expect(news).toHaveCount(0);
});

test('turned off on this phone: nothing kept, offline shows the offline page', async ({ page, context }) => {
  await offOnThisPhone(page);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await visitAndStore(page, '/dashboard/physiotherapist', { offline: false });
  await page.waitForTimeout(5_000);
  await noOfflinePrompt(page);
  expect((await cacheNames(page)).some((name) => name.startsWith('rh-pages-')), 'no pages stored').toBe(false);
  expect(await storeCount(page, 'vaults')).toBeLessThanOrEqual(0);

  await context.setOffline(true);
  stopWebsite();
  try {
    await page.goto('/dashboard/physiotherapist').catch(() => undefined);
    expect(await page.title()).toMatch(/You're offline/);
  } finally {
    await startWebsite();
    await context.setOffline(false);
  }
});

test('turned off on this phone: offline, a save is refused at once (no endless spinner) and a banner says so', async ({ page, context }) => {
  const banner = page.getByText('You’re offline. Changes won’t save until you’re back online.');
  try {
    const { patientId } = seedTestPatient();
    await offOnThisPhone(page);
    await snoozeAppSetup(page);
    await signIn(page, PHYSIO_ID);
    await page.goto(`/dashboard/physiotherapist/patients/${patientId}?tab=notes`);
    const write = page.getByRole('button', { name: /Write a clinical note for today/ });
    await expect(write).toBeVisible({ timeout: 60_000 });

    await context.setOffline(true);
    await expect(banner).toBeVisible({ timeout: 10_000 });
    await write.click();
    const subjective = page.getByRole('textbox', { name: 'Subjective' });
    await subjective.fill('Typed with no internet');
    const started = Date.now();
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText(/You’re offline, so this wasn’t saved/).first()).toBeVisible({ timeout: 10_000 });
    expect(Date.now() - started, 'refused straight away').toBeLessThan(10_000);
    // What was typed is still there to save later, and nothing reached the server
    await expect(subjective).toHaveValue('Typed with no internet');

    await context.setOffline(false);
    await expect(banner).toBeHidden({ timeout: 15_000 });
    expect(offlineWrites().notes.filter((note) => note.subjective === 'Typed with no internet')).toHaveLength(0);
  } finally {
    await context.setOffline(false);
  }
});

test('switched off on Rehabify’s side: the phone wipes its copy at its next check-in, then gets ready again as a new phone', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  await offlineReady(page);
  const before = await page.evaluate(() => localStorage.getItem('rh_offline_device'));
  expect(before).toBeTruthy();
  const registered = () =>
    (JSON.parse(convexRunAs(PHYSIO_ID, 'offline:listMyDevices', {}) || '[]') as { deviceId: string }[]).map((device) => device.deviceId);
  expect(registered()).toEqual([before]);

  // Switched off (as when a phone unseen for 90 days makes room for a new one), and its hourly
  // check-in is due
  clearTestDevices(PHYSIO_ID);
  await ageOpenCopy(page, { checkedAt: 1 });
  await page.reload();
  // The old copy is wiped, and the phone registers again under a new id
  await expect.poll(registered, { timeout: 90_000, intervals: [3_000] }).toHaveLength(1);
  const [renewed] = registered();
  expect(renewed).not.toBe(before);
  await offlineReady(page);
  expect(await page.evaluate(() => localStorage.getItem('rh_offline_device'))).toBe(renewed);
  await noOfflinePrompt(page);
});
