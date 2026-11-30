/**
 * The offline vault: sets itself up online (no PIN, no prompt), nothing readable in the phone's
 * storage, opens offline straight away, locks after 14 days without checking in with Rehabify and
 * opens again once online, wiped on sign-out. The optional PIN (Settings): never asked online, asked
 * offline only after 12 hours unused (not within them), 10 wrong PINs wipe; removable; a PIN from when one was compulsory is
 * removed the next time the phone is online.
 * Offline steps stop the local website too (Playwright's offline switch misses the service worker).
 */
import { expect, test, type Page } from '@playwright/test';
import {
  CLINIC_OWNER_ID,
  PHYSIO_ID,
  ageOpenCopy,
  clearTestDevices,
  noOfflinePrompt,
  offlineReady,
  shows,
  signIn,
  snoozeAppSetup,
  startWebsite,
  stopWebsite,
  storeCount,
  visitAndStore,
  websiteUp,
} from './helpers';

const PIN = '135790';
const SETTINGS = '/dashboard/physiotherapist/settings/alerts';

/** Everything in the phone's offline store and local storage, as text, to search for plain data. */
async function rawDeviceText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const asText = (value: unknown): string => {
      if (value instanceof ArrayBuffer) return new TextDecoder('latin1').decode(new Uint8Array(value));
      if (ArrayBuffer.isView(value)) return new TextDecoder('latin1').decode(value as Uint8Array);
      if (value && typeof value === 'object') return Object.values(value).map(asText).join(' ');
      return String(value);
    };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('rehabify-vault');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const parts: string[] = [];
    for (const store of Array.from(db.objectStoreNames)) {
      const rows = await new Promise<unknown[]>((resolve) => {
        const all = db.transaction(store).objectStore(store).getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = () => resolve([]);
      });
      parts.push(...rows.map(asText));
    }
    db.close();
    for (let i = 0; i < localStorage.length; i++) parts.push(localStorage.getItem(localStorage.key(i)!) ?? '');
    return parts.join('\n');
  });
}

/** The PIN fields on this phone's vault rows ("chosen" = added in Settings). */
async function vaultPins(page: Page): Promise<{ pin: boolean; chosen: boolean }[]> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('rehabify-vault');
        request.onsuccess = () => {
          const db = request.result;
          const all = db.transaction('vaults').objectStore('vaults').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(all.result.map((row: { wrappedByPin?: unknown; pinOptIn?: boolean }) => ({ pin: Boolean(row.wrappedByPin), chosen: row.pinOptIn === true })));
          };
          all.onerror = () => {
            db.close();
            resolve([]);
          };
        };
        request.onerror = () => resolve([]);
      })
  );
}

/** As if set up before PINs became optional: the PIN loses its "chosen in Settings" mark. */
async function makePinCompulsoryStyle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open('rehabify-vault');
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('vaults', 'readwrite');
          const cursor = tx.objectStore('vaults').openCursor();
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) return;
            const value = { ...row.value };
            delete value.pinOptIn;
            row.update(value);
            row.continue();
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      })
  );
}

async function goOffline(page: Page) {
  await page.context().setOffline(true);
  stopWebsite();
  expect(await websiteUp(), 'website must really be down').toBe(false);
}

async function goOnline(page: Page) {
  await startWebsite();
  await page.context().setOffline(false);
}

async function unlock(page: Page, pin: string) {
  await page.getByLabel('PIN', { exact: true }).fill(pin);
  await page.getByRole('button', { name: 'Unlock' }).click();
}

/** Settings › Without internet › Add a PIN. */
async function addPin(page: Page) {
  await page.goto(SETTINGS);
  await page.getByRole('button', { name: 'Add a PIN' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an offline PIN' });
  await dialog.getByLabel('New PIN').fill(PIN);
  await dialog.getByLabel('Type it again').fill(PIN);
  await dialog.getByRole('button', { name: 'Add PIN' }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  await expect(page.getByText(/On for this phone, locked with your PIN/)).toBeVisible({ timeout: 30_000 });
}

test('physio: sets itself up (no PIN, no prompt), encrypted on the phone, opens offline straight away', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  await offlineReady(page);
  await visitAndStore(page, '/dashboard/physiotherapist');
  await visitAndStore(page, '/dashboard/physiotherapist/patients');
  await expect(page.getByText(/Testpatient/).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => storeCount(page, 'queries'), { timeout: 30_000 }).toBeGreaterThan(3);
  await noOfflinePrompt(page);

  // Nothing readable on the phone: no patient names or ids
  expect(await rawDeviceText(page)).not.toMatch(/Testpatient|RH-P-9000|offline-physio/);

  await goOffline(page);
  try {
    await page.goto('/dashboard/physiotherapist/patients');
    expect(await shows(page.getByText(/Testpatient/).filter({ visible: true }).first(), 30_000), 'patient names offline').toBe(true);
    await noOfflinePrompt(page);

    // The app launched offline (start page /dashboard) goes to the physio portal
    await page.goto('/dashboard?source=pwa');
    await expect(page).toHaveURL(/\/dashboard\/physiotherapist/, { timeout: 30_000 });
  } finally {
    await goOnline(page);
  }

  // Signing out wipes this person's offline data
  await page.goto('/dashboard/physiotherapist');
  await page.waitForFunction(() => (window as any).Clerk?.loaded === true, null, { timeout: 90_000 });
  // Not awaited inside the page: signing out navigates away
  await page.evaluate(() => {
    void (window as any).Clerk.signOut();
  });
  await expect.poll(() => storeCount(page, 'queries'), { timeout: 30_000 }).toBe(0);
});

test('clinic owner: opens offline with the clinic and its patients, page after page', async ({ page }) => {
  clearTestDevices(CLINIC_OWNER_ID);
  await snoozeAppSetup(page);
  await signIn(page, CLINIC_OWNER_ID);
  await page.goto('/dashboard/clinic');
  await offlineReady(page);
  await visitAndStore(page, '/dashboard/clinic');
  await visitAndStore(page, '/dashboard/clinic/patients');
  await expect(page.getByText(/Clinicpatient/).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  expect(await rawDeviceText(page)).not.toMatch(/Clinicpatient|Test Clinic \(fake\)|RH-P-9001/);

  await goOffline(page);
  try {
    await page.goto('/dashboard/clinic/patients');
    expect(await shows(page.getByText(/Clinicpatient/).filter({ visible: true }).first(), 30_000)).toBe(true);
    // Moving to another page offline (a full page load) opens straight away too
    await page.goto('/dashboard/clinic');
    expect(await shows(page.getByText('Test Clinic (fake)').filter({ visible: true }).first(), 30_000)).toBe(true);
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeHidden();
  } finally {
    await goOnline(page);
  }
});

test('14 days without checking in: locked offline, open again once online (and renewed)', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  await offlineReady(page);
  await visitAndStore(page, '/dashboard/physiotherapist');

  // As if the phone last checked in with Rehabify more than 14 days ago
  const longAgo = Date.now() - 15 * 24 * 60 * 60 * 1000;
  await ageOpenCopy(page, { checkedAt: longAgo, expiresAt: longAgo + 14 * 24 * 60 * 60 * 1000 });
  await goOffline(page);
  try {
    await page.goto('/dashboard/physiotherapist');
    await expect(page.getByText(/opens offline only within 14 days/)).toBeVisible({ timeout: 30_000 });
    await noOfflinePrompt(page);
  } finally {
    await goOnline(page);
  }

  // Online and signed in: it opens again with this phone's key from Rehabify, for another 14 days
  await page.goto('/dashboard/physiotherapist');
  await offlineReady(page);
  const expiresAt = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const request = indexedDB.open('rehabify-vault');
        request.onsuccess = () => {
          const db = request.result;
          const all = db.transaction('unlocked').objectStore('unlocked').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(Math.max(0, ...all.result.map((row: { expiresAt: number }) => row.expiresAt)));
          };
        };
      })
  );
  expect(expiresAt).toBeGreaterThan(Date.now() + 13 * 24 * 60 * 60 * 1000);
});

test('optional PIN: never asked online, offline only after 12 hours unused; 10 wrong PINs wipe the saved data', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  await offlineReady(page);
  await addPin(page);
  expect(await vaultPins(page)).toEqual([{ pin: true, chosen: true }]);
  await visitAndStore(page, '/dashboard/physiotherapist');

  // Online, with a PIN: never asked (a reload opens straight away)
  await page.reload();
  await expect(page.getByRole('link', { name: /patients/i }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel('PIN', { exact: true })).toHaveCount(0);

  // As if 12 hours passed without use
  await ageOpenCopy(page, { expiresAt: Date.now() - 1_000 });
  await goOffline(page);
  try {
    // A controllable clock for the offline part only (online sign-in needs real timers)
    await page.clock.install();
    await page.goto('/dashboard/physiotherapist');
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible({ timeout: 30_000 });
    await unlock(page, '000000');
    await expect(page.getByText('That PIN isn’t right.')).toBeVisible({ timeout: 30_000 });
    await unlock(page, PIN);
    await expect(page.getByRole('link', { name: /patients/i }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

    // An hour without use: still open (no PIN at every visit)
    await page.clock.fastForward('01:00:00');
    await page.waitForTimeout(1_000);
    await expect(page.getByLabel('PIN', { exact: true })).toHaveCount(0);

    // Twelve hours without use: locked again
    await page.clock.fastForward('11:00:31');
    await expect(page.getByLabel('PIN', { exact: true })).toBeVisible({ timeout: 30_000 });

    for (let attempt = 1; attempt <= 10; attempt++) {
      await unlock(page, '000000');
      if (attempt < 10) await expect(page.getByText('That PIN isn’t right.')).toBeVisible({ timeout: 30_000 });
    }
    await expect(page.getByRole('heading', { name: 'Offline data removed' })).toBeVisible({ timeout: 30_000 });
    expect(await storeCount(page, 'queries')).toBe(0);
  } finally {
    await goOnline(page);
  }
});

test('a PIN can be removed; one from when PINs were compulsory goes by itself once online', async ({ page }) => {
  clearTestDevices(PHYSIO_ID);
  await snoozeAppSetup(page);
  await signIn(page, PHYSIO_ID);
  await page.goto('/dashboard/physiotherapist');
  await offlineReady(page);

  // Removed in Settings
  await addPin(page);
  await page.getByRole('button', { name: 'Remove PIN' }).click();
  await expect(page.getByText(/On for this phone\. Pages you open/)).toBeVisible({ timeout: 30_000 });
  expect(await vaultPins(page)).toEqual([{ pin: false, chosen: false }]);

  // A PIN from before (no "chosen" mark), on a locked copy: gone at the next online visit
  await addPin(page);
  await makePinCompulsoryStyle(page);
  await ageOpenCopy(page, { expiresAt: Date.now() - 1_000 });
  await page.reload();
  await expect(page.getByText(/On for this phone\. Pages you open/)).toBeVisible({ timeout: 60_000 });
  expect(await vaultPins(page)).toEqual([{ pin: false, chosen: false }]);
  await noOfflinePrompt(page);
});
