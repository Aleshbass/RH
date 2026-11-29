/**
 * Offline mode on "pilot": only accounts an admin put in the pilot keep anything on the phone, and
 * taking someone out wipes their phone's offline copy and stored pages the next time they're online.
 * Runs only against a build with NEXT_PUBLIC_OFFLINE_MODE=pilot (everyone.offline.ts covers "on").
 */
import { expect, test } from '@playwright/test';
import {
  PHYSIO_ID,
  cacheNames,
  clearTestDevices,
  noOfflinePrompt,
  offlineReady,
  offlineWrites,
  seedTestPatient,
  setPilot,
  signIn,
  snoozeAppSetup,
  startWebsite,
  stopWebsite,
  storeCount,
  visitAndStore,
} from './helpers';

test.skip(process.env.NEXT_PUBLIC_OFFLINE_MODE !== 'pilot', 'Offline mode "pilot" only');

test('not in the pilot: nothing kept, no prompt, offline shows the offline page', async ({ page, context }) => {
  setPilot(PHYSIO_ID, false);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await visitAndStore(page, '/dashboard/physiotherapist', { offline: false });
  await page.waitForTimeout(5000);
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
    // The other tests run with the test accounts in the pilot
    setPilot(PHYSIO_ID, true);
  }
});

test('not in the pilot: offline, a save is refused at once (no endless spinner) and a banner says so', async ({ page, context }) => {
  setPilot(PHYSIO_ID, false);
  const banner = page.getByText('You’re offline. Changes won’t save until you’re back online.');
  try {
    const { patientId } = seedTestPatient();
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
    // The other tests run with the test accounts in the pilot
    setPilot(PHYSIO_ID, true);
  }
});

test('in the pilot, then taken out: the phone wipes its offline copy and pages', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  setPilot(PHYSIO_ID, true);
  try {
    await snoozeAppSetup(page);
    await signIn(page, PHYSIO_ID);
    await page.goto('/dashboard/physiotherapist');
    // In the pilot: offline use sets itself up, without asking
    await offlineReady(page);
    await noOfflinePrompt(page);
    await visitAndStore(page, '/dashboard/physiotherapist');
    expect((await cacheNames(page)).some((name) => name.startsWith('rh-pages-'))).toBe(true);

    // An admin takes them out of the pilot: next time online, everything offline goes
    setPilot(PHYSIO_ID, false);
    await page.reload();
    await expect.poll(() => storeCount(page, 'vaults'), { timeout: 60_000 }).toBeLessThanOrEqual(0);
    await expect
      .poll(async () => (await cacheNames(page)).some((name) => name.startsWith('rh-pages-')), { timeout: 60_000 })
      .toBe(false);
  } finally {
    setPilot(PHYSIO_ID, true);
  }
});
