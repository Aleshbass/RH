import { execFileSync, execSync, spawn } from 'node:child_process';
import { expect, type Locator, type Page } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });

const SECRET = process.env.CLERK_SECRET_KEY ?? '';
if (!SECRET.startsWith('sk_test_')) {
  throw new Error('Offline tests only run against the Clerk DEVELOPMENT instance (CLERK_SECRET_KEY=sk_test_...)');
}

export const PORT = 3100;
export const PHYSIO_ID = process.env.OFFLINE_TEST_PHYSIO_CLERK_ID ?? '';
export const CLINIC_OWNER_ID = process.env.OFFLINE_TEST_CLINIC_CLERK_ID ?? '';
export const PATIENT_ID = process.env.OFFLINE_TEST_PATIENT_CLERK_ID ?? '';

/** A short network drop on this machine (not a refusal by the server): worth trying again. */
const NETWORK_DROP = /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up/;

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Runs the Convex CLI against the isolated offline test project and returns what it printed.
 * On Windows, Node sometimes crashes while the CLI exits ("UV_HANDLE_CLOSING"), after the work is
 * done: a printed result counts, otherwise it tries again. A short network drop is tried again too
 * (the test helpers' functions are safe to repeat).
 */
function convexCli(args: string[]): string {
  if (!(process.env.CONVEX_DEPLOYMENT ?? '').startsWith('dev:energized-mosquito')) {
    throw new Error('Refusing: CONVEX_DEPLOYMENT is not the isolated offline test project');
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      return execFileSync(process.execPath, ['node_modules/convex/bin/main.js', ...args], { encoding: 'utf8', timeout: 180_000 });
    } catch (error) {
      lastError = error;
      const failed = error as { stdout?: string; stderr?: string };
      const output = `${failed.stderr ?? ''}${failed.stdout ?? ''}${String(error)}`;
      const crashedOnExit = /UV_HANDLE_CLOSING/.test(output);
      if (crashedOnExit && failed.stdout?.trim()) return failed.stdout;
      if (!crashedOnExit && !NETWORK_DROP.test(output)) throw error;
      if (!crashedOnExit) sleepSync(5_000 * attempt);
    }
  }
  throw lastError;
}

/** fetch that rides out a short network drop on this machine. */
async function netFetch(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5_000 * attempt));
    }
  }
}

/** Runs a Convex function as a test user (isolated offline test project only). */
export function convexRunAs(clerkUserId: string, fn: string, args: Record<string, unknown>): string {
  return convexCli(['run', '--identity', JSON.stringify({ subject: clerkUserId }), fn, JSON.stringify(args)]);
}

/**
 * The fake patient in the test physio's care, with a two-exercise programme. Also clears what the
 * offline-saving tests wrote last time (check-ins, exercise logs, notes written from a phone).
 */
export function seedTestPatient(): { patientId: string; programId: string } {
  if (!PATIENT_ID) throw new Error('Missing OFFLINE_TEST_PATIENT_CLERK_ID in .env.local');
  return JSON.parse(
    convexCli(['run', 'testOnlyOffline:seedTestPatient', JSON.stringify({ clerkId: PATIENT_ID, physioClerkId: PHYSIO_ID })])
  );
}

export type OfflineWrites = {
  checkIns: { clientId: string | null; painScore: number; createdAt: number; syncedAt: number | null }[];
  logs: { clientId: string | null; itemIndex: number; itemKey: string | null; createdAt: number }[];
  notes: { _id: string; clientId: string | null; subjective: string | null; editedAt: number | null }[];
  /** Education items ticked off ("item") and "Done for today" ("finish") */
  ticks: { kind: 'item' | 'finish'; itemIndex: number | null; doneCount: number | null; total: number | null; createdAt: number }[];
  /** The test physio's latest "finished the programme" alert */
  finishedAlert: { title: string | null; body: string | null } | null;
  /** Phase 4: the test patient's care plans, programmes, and scores and questionnaires sent from a phone */
  plans: { version: number; title: string; status: string; lastClientId: string | null }[];
  programs: { _id: string; title: string; items: string[]; keys: (string | null)[]; sets: (number | null)[]; lastClientId: string | null; updatedAt: number }[];
  outcomes: { clientId: string | null; pain: number | null; createdAt: number }[];
  questionnaires: { clientId: string | null; instrument: string; completedAt: number | null }[];
};

/** What the server has saved from phones' ids (to check each change arrived exactly once). */
export function offlineWrites(): OfflineWrites {
  return JSON.parse(
    convexCli(['run', 'testOnlyOffline:offlineWritesFor', JSON.stringify({ patientClerkId: PATIENT_ID, physioClerkId: PHYSIO_ID })])
  );
}

/**
 * Each test run is a fresh browser, so a new "device": switch the test user's devices off first,
 * or repeated runs reach the 10-device limit (convex/offline.ts).
 */
export function clearTestDevices(clerkUserId: string) {
  const devices = JSON.parse(convexRunAs(clerkUserId, 'offline:listMyDevices', {}) || '[]') as { deviceId: string }[];
  for (const device of devices) convexRunAs(clerkUserId, 'offline:revokeDevice', { deviceId: device.deviceId });
}

/** Puts a test account in or out of the offline pilot (local test helper convex/testOnlyOffline.ts). */
export function setPilot(clerkUserId: string, on: boolean) {
  convexCli(['run', 'testOnlyOffline:setPilotByClerkId', JSON.stringify({ clerkId: clerkUserId, on })]);
}

/** Signs in with a one-time Clerk ticket (no password or email code needed). */
export async function signIn(page: Page, clerkUserId: string) {
  if (!clerkUserId) throw new Error('Missing test user id in .env.local');
  const res = await netFetch('https://api.clerk.com/v1/sign_in_tokens', {
    method: 'POST',
    headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: clerkUserId, expires_in_seconds: 300 }),
  });
  if (!res.ok) throw new Error(`Clerk sign_in_tokens ${res.status}`);
  const { token } = (await res.json()) as { token: string };
  await page.goto('/sign-in');
  await page.waitForFunction(() => (window as any).Clerk?.loaded === true, null, { timeout: 90_000 });
  await page.evaluate(async (ticket) => {
    const clerk = (window as any).Clerk;
    const attempt = await clerk.client.signIn.create({ strategy: 'ticket', ticket });
    await clerk.setActive({ session: attempt.createdSessionId });
  }, token);
}

/**
 * The welcome tours count as already seen on this phone, the physio setup reminder as already
 * shown this visit (prompts take turns with them), and the cookie question as answered
 * ("Essential only"): the banner sits over the bottom of the screen. The one-time "works without
 * internet" news counts as seen too (components/offline/OfflineAnnouncement.tsx), unless a test is
 * about it.
 */
export async function skipTours(page: Page, { offlineNews = false }: { offlineNews?: boolean } = {}) {
  await page.context().addCookies([
    { name: "rh_consent", value: `v1.offline-tests-${Date.now().toString(36)}.a0.${Date.now().toString(36)}.R`, url: `http://localhost:${PORT}` },
  ]);
  await page.addInitScript((showNews) => {
    localStorage.setItem('rehabify:physio-tour-version', '99');
    localStorage.setItem('rehabify:clinic-tour-version', '99');
    sessionStorage.setItem('rehabify:physio-setup-reminder', '1');
    if (!showNews) localStorage.setItem('rh_offline_news_seen', '1');
  }, offlineNews);
}

/** Forgets that a test user has seen the "works without internet" news (local helper convex/testOnlyOffline.ts). */
export function resetOfflineNews(clerkUserId: string) {
  convexCli(['run', 'testOnlyOffline:resetIntro', JSON.stringify({ clerkId: clerkUserId, key: 'offline_launch_2026_12' })]);
}

/**
 * For tests that aren't about them: the self-opening app-install prompt starts snoozed, as after
 * "Not now", and the welcome tours as seen. (Offline use has no prompt: it sets itself up.)
 */
export async function snoozePrompts(page: Page) {
  await snoozeAppSetup(page);
}

/** The app-install prompt starts snoozed; tours seen. */
export async function snoozeAppSetup(page: Page) {
  await skipTours(page);
  await page.addInitScript(() => {
    localStorage.setItem('rh_app_setup_snoozed_until', String(Date.now() + 24 * 60 * 60 * 1000));
  });
}

type OfflineStore = 'vaults' | 'unlocked' | 'queries' | 'outbox';

/** Rows in one of the phone's offline stores (lib/offline/db.ts); -1 mid-navigation. */
export async function storeCount(page: Page, store: OfflineStore): Promise<number> {
  return page
    .evaluate(
      (name) =>
        new Promise<number>((resolve) => {
          const request = indexedDB.open('rehabify-vault');
          request.onsuccess = () => {
            const db = request.result;
            // Closed straight after, or this connection would hold up the app's wipe
            const done = (value: number) => {
              db.close();
              resolve(value);
            };
            try {
              const count = db.transaction(name).objectStore(name).count();
              count.onsuccess = () => done(count.result);
              count.onerror = () => done(-1);
            } catch {
              done(0);
            }
          };
          request.onerror = () => resolve(-1);
        }),
      store
    )
    .catch(() => -1);
}

/** Offline use has set itself up on this phone (no PIN, no prompt): a copy, open. */
export async function offlineReady(page: Page) {
  await expect.poll(() => storeCount(page, 'unlocked'), { timeout: 60_000, intervals: [1_000] }).toBeGreaterThan(0);
  expect(await storeCount(page, 'vaults')).toBe(1);
}

/** The offline set-up never asks anything: no "without internet" dialog. */
export async function noOfflinePrompt(page: Page) {
  await expect(page.getByRole('dialog', { name: /without internet/i })).toHaveCount(0);
  await expect(page.getByLabel('PIN', { exact: true })).toHaveCount(0);
}

/**
 * Changes the open copy's record (lib/offline/db.ts UnlockedRow) as if time had passed: `expiresAt`
 * (its 14 days, or a PIN's 12 hours) and `checkedAt` (its last check-in with Rehabify).
 */
export async function ageOpenCopy(page: Page, change: { expiresAt?: number; checkedAt?: number }) {
  await page.evaluate(
    (patch) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('rehabify-vault');
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('unlocked', 'readwrite');
          const store = tx.objectStore('unlocked');
          const all = store.openCursor();
          all.onsuccess = () => {
            const cursor = all.result;
            if (!cursor) return;
            cursor.update({ ...cursor.value, ...patch });
            cursor.continue();
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
        request.onerror = () => reject(request.error);
      }),
    change
  );
}

/**
 * Opens a page twice: the first visit installs the service worker, the second is stored by it.
 * With offline mode on "pilot", offline use starts a moment after sign-in (once the account's pilot
 * switch has loaded), so it waits for that first, unless the account isn't expected to be in it.
 * (Build and run with NEXT_PUBLIC_OFFLINE_MODE set the same: "on" or "pilot".)
 */
export async function visitAndStore(page: Page, path: string, { offline = true }: { offline?: boolean } = {}) {
  await page.goto(path);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  if (offline && process.env.NEXT_PUBLIC_OFFLINE_MODE === 'pilot') {
    await page.waitForFunction(() => localStorage.getItem('rh_offline_pilot') === '1', null, { timeout: 60_000 });
  }
  if (offline) {
    // The service worker has the switch (it keeps it in rh-config), so this reload is stored
    await page.waitForFunction(
      async () => {
        const saved = await (await caches.open('rh-config')).match('/__rehabify/offline-pages');
        return saved ? ((await saved.json()) as { on?: boolean }).on === true : false;
      },
      null,
      { timeout: 60_000, polling: 500 }
    );
  }
  await page.reload();
  // Let the service worker hear the offline-mode switch and store the page
  await page.waitForTimeout(1500);
}

/** True once the element shows up within the time limit. */
export const shows = (locator: Locator, timeout: number) =>
  locator.waitFor({ state: 'visible', timeout }).then(
    () => true,
    () => false
  );

/** Real offline for the service worker too: the local website is switched off. */
export function stopWebsite() {
  execSync(
    `powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"`,
    { stdio: 'ignore' }
  );
}

export async function websiteUp() {
  return fetch(`http://localhost:${PORT}/offline.html`).then(
    (r) => r.ok,
    () => false
  );
}

export async function startWebsite() {
  if (await websiteUp()) return;
  spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
    detached: true,
    stdio: 'ignore',
  }).unref();
  for (let i = 0; i < 90; i++) {
    if (await websiteUp()) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('website did not come back');
}

/** Every URL in every Cache Storage cache, with its status. */
export async function cachedEntries(page: Page) {
  return page.evaluate(async () => {
    const out: { cache: string; url: string; status: number }[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        out.push({ cache: name, url: request.url, status: response?.status ?? 0 });
      }
    }
    return out;
  });
}

export async function cacheNames(page: Page) {
  return page.evaluate(() => caches.keys());
}
