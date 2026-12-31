'use client';

/**
 * The offline vault: one person's encrypted data on this phone, and whether it's open.
 *
 * - Set up by itself, online, when someone opens their portal with offline use on
 *   (lib/offline/setup.ts): a random data key, locked by this phone's secret from Convex
 *   (convex/offline.ts). No PIN and no prompt.
 * - Without a PIN the copy stays open on this phone, so it opens offline straight away, until 14
 *   days after the phone last checked in with Rehabify (online it checks in at most hourly). Past
 *   that it stays locked until the phone is online and signed in again. The phone's own screen
 *   lock keeps other people out, as for any app.
 * - A PIN is optional (Settings › Without internet, for shared phones): the data key is then also
 *   locked by the PIN, the copy locks after 12 hours unused, offline the PIN opens it, and 10 wrong
 *   PINs in a row wipe it (it's all on the server anyway). Online the phone's secret opens it.
 * - The open key can't be exported, from memory or from storage.
 */
import { useSyncExternalStore } from 'react';
import Dexie from 'dexie';
import type { Value } from 'convex/values';
import {
  PIN_ITERATIONS,
  keyFromDeviceSecret,
  keyFromPin,
  newDataKey,
  open,
  randomBytes,
  seal,
  unwrapDataKey,
  wrapDataKey,
  type Sealed,
} from './crypto';
import { deleteOfflineDb, offlineDb, type VaultRow } from './db';

/**
 * With a PIN: locks after this long unused, so it's asked about once a day at most, never at every
 * visit (owner, 29 Nov 2026: typing it each time is a bad experience). Online it's never asked.
 */
export const PIN_LOCK_MS = 12 * 60 * 60 * 1000;
/** Without a PIN: opens offline until this long after the phone last checked in with Rehabify */
export const OFFLINE_ACCESS_MS = 14 * 24 * 60 * 60 * 1000;
/** Online, an open copy without a PIN checks in (renewing those 14 days) at most this often */
export const CHECK_IN_EVERY_MS = 60 * 60 * 1000;
export const MAX_PIN_ATTEMPTS = 10;
export const PIN_PATTERN = /^\d{4,6}$/;
/** Saved answers older than this are dropped, and each person keeps at most MAX_SAVED */
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_SAVED = 400;
const DEVICE_ID_KEY = 'rh_offline_device';

export type VaultStatus = 'unknown' | 'none' | 'locked' | 'unlocked';
export type VaultState = {
  status: VaultStatus;
  userId: string | null;
  /** A PIN was added in Settings: offline, a locked copy opens with it */
  hasPin: boolean;
  failedAttempts: number;
  /** The saved data was just removed after too many wrong PINs (the offline screen says why) */
  wipedForPins: boolean;
};

const SERVER_STATE: VaultState = { status: 'unknown', userId: null, hasPin: false, failedAttempts: 0, wipedForPins: false };
let state: VaultState = SERVER_STATE;
let dataKey: CryptoKey | null = null;
/** Without a PIN: when the open copy last checked in, and when it locks if it doesn't again */
let checkedInAt = 0;
let openUntil = 0;
/** This phone's secret for the signed-in person, held in memory while online */
let deviceSecret: { userId: string; secret: string } | null = null;
const listeners = new Set<() => void>();

function update(patch: Partial<VaultState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function subscribeVault(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVault(): VaultState {
  return useSyncExternalStore(subscribeVault, () => state, () => SERVER_STATE);
}

export function vaultState(): VaultState {
  return state;
}

/** A random id for this phone (not secret; the server pairs it with the secret). */
export function deviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_ID_KEY);
    if (saved) return saved;
    const id = btoa(String.fromCharCode(...randomBytes(24))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return '';
  }
}

/** After the phone was switched off: the next set-up registers it as a new device. */
export function forgetDeviceId() {
  try {
    localStorage.removeItem(DEVICE_ID_KEY);
  } catch {
    // Storage blocked: nothing saved
  }
}

export function rememberDeviceSecret(userId: string, secret: string) {
  deviceSecret = { userId, secret };
}

export function deviceSecretFor(userId: string): string | null {
  return deviceSecret?.userId === userId ? deviceSecret.secret : null;
}

function rowHasPin(row: VaultRow | undefined): boolean {
  return Boolean(row?.wrappedByPin && row.pinSalt);
}

/** The same vault without its PIN (removed in Settings, or a PIN from when one was compulsory). */
function withoutPin(row: VaultRow): VaultRow {
  return {
    userId: row.userId,
    deviceId: row.deviceId,
    deviceSalt: row.deviceSalt,
    wrappedByDevice: row.wrappedByDevice,
    failedAttempts: 0,
    createdAt: row.createdAt,
  };
}

/**
 * Finds out whether this person has a vault on this phone: open (no PIN and checked in within 14
 * days, or a PIN copy used in the last 12 hours), locked, or none.
 */
export async function loadVault(userId: string): Promise<VaultStatus> {
  if (state.userId === userId && state.status !== 'unknown') return state.status;
  dataKey = null;
  const db = offlineDb();
  const row = await db?.vaults.get(userId);
  const hasPin = rowHasPin(row);
  if (db && row) {
    const kept = await db.unlocked.get(userId);
    if (kept && kept.expiresAt > Date.now()) {
      dataKey = kept.key;
      checkedInAt = kept.checkedAt ?? 0;
      openUntil = kept.expiresAt;
      update({ userId, status: 'unlocked', hasPin, failedAttempts: row.failedAttempts });
      touch();
      return state.status;
    }
    if (kept) await db.unlocked.delete(userId);
  }
  update({ userId, status: row ? 'locked' : 'none', hasPin, failedAttempts: row?.failedAttempts ?? 0 });
  return state.status;
}

let keptOpenAt = 0;

/**
 * Keeps the vault open across page loads (the key stays non-extractable): with a PIN until 12
 * hours without use, without one until 14 days after the last check-in.
 */
async function keepOpen(userId: string) {
  const db = offlineDb();
  if (!db || !dataKey) return;
  keptOpenAt = Date.now();
  openUntil = state.hasPin ? keptOpenAt + PIN_LOCK_MS : checkedInAt + OFFLINE_ACCESS_MS;
  await db.unlocked.put({ userId, key: dataKey, expiresAt: openUntil, checkedAt: state.hasPin ? undefined : checkedInAt });
}

async function forgetOpen(userId: string | null) {
  keptOpenAt = 0;
  openUntil = 0;
  if (userId) await offlineDb()?.unlocked.delete(userId);
}

/** One set-up at a time across tabs, so two tabs opening at once can't make two different keys. */
async function oneSetupAtATime(run: () => Promise<void>) {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks?.request) return run();
  await locks.request('rehabify-vault-setup', run);
}

/**
 * First set-up, online (lib/offline/setup.ts): a new data key locked by this phone's secret. No
 * PIN. If another tab set it up meanwhile, that one is opened instead.
 */
export async function createVault(userId: string, secret: string) {
  const db = offlineDb();
  if (!db) throw new Error('This browser can’t keep data for offline use');
  await oneSetupAtATime(async () => {
    if (await db.vaults.get(userId)) {
      await unlockWithDevice(userId, secret);
      return;
    }
    const key = await newDataKey();
    const deviceSalt = randomBytes(16);
    const row: VaultRow = {
      userId,
      deviceId: deviceId(),
      deviceSalt,
      wrappedByDevice: await wrapDataKey(key, await keyFromDeviceSecret(secret, deviceSalt)),
      failedAttempts: 0,
      createdAt: Date.now(),
    };
    await db.vaults.put(row);
    // In memory, only a non-extractable copy
    dataKey = await unwrapDataKey(row.wrappedByDevice, await keyFromDeviceSecret(secret, deviceSalt));
    // Ask the browser not to clear this data under storage pressure
    void navigator.storage?.persist?.().catch(() => undefined);
    checkedInAt = Date.now();
    update({ userId, status: 'unlocked', hasPin: false, failedAttempts: 0, wipedForPins: false });
    await keepOpen(userId);
  });
}

/** Offline unlock with the PIN (only for a vault with one). "wiped" after too many wrong PINs. */
export async function unlockWithPin(userId: string, pin: string): Promise<'ok' | 'wrong' | 'wiped'> {
  const db = offlineDb();
  const row = await db?.vaults.get(userId);
  if (!db || !row) {
    update({ userId, status: 'none', hasPin: false, failedAttempts: 0 });
    return 'wiped';
  }
  if (!row.wrappedByPin || !row.pinSalt) {
    update({ hasPin: false });
    return 'wrong';
  }
  try {
    dataKey = await unwrapDataKey(row.wrappedByPin, await keyFromPin(pin, row.pinSalt, row.pinIterations));
  } catch {
    const failedAttempts = row.failedAttempts + 1;
    if (failedAttempts >= MAX_PIN_ATTEMPTS) {
      await wipeUser(userId);
      update({ wipedForPins: true });
      return 'wiped';
    }
    await db.vaults.update(userId, { failedAttempts });
    update({ failedAttempts });
    return 'wrong';
  }
  if (row.failedAttempts) await db.vaults.update(userId, { failedAttempts: 0 });
  update({ userId, status: 'unlocked', hasPin: true, failedAttempts: 0 });
  touch();
  await keepOpen(userId);
  void prune(userId);
  return 'ok';
}

/**
 * Online unlock with the device secret (signing in proves who it is, so wrong-PIN counts reset).
 * A PIN from when one was compulsory is removed here: the person never chose it.
 */
export async function unlockWithDevice(userId: string, secret: string): Promise<boolean> {
  const db = offlineDb();
  const row = await db?.vaults.get(userId);
  if (!db || !row) return false;
  try {
    dataKey = await unwrapDataKey(row.wrappedByDevice, await keyFromDeviceSecret(secret, row.deviceSalt));
  } catch {
    return false;
  }
  let hasPin = rowHasPin(row);
  if (hasPin && !row.pinOptIn) {
    await db.vaults.put(withoutPin(row));
    hasPin = false;
  } else if (row.failedAttempts) {
    await db.vaults.update(userId, { failedAttempts: 0 });
  }
  checkedInAt = Date.now();
  update({ userId, status: 'unlocked', hasPin, failedAttempts: 0 });
  touch();
  await keepOpen(userId);
  void prune(userId);
  return true;
}

/**
 * Online with the copy open: time to check in with Rehabify (the phone hasn't been switched off)?
 * Hourly without a PIN, which renews the 14 days; straight away for a PIN from when one was
 * compulsory, which the check-in removes.
 */
export async function checkInDue(userId: string): Promise<boolean> {
  if (!usable(userId)) return false;
  const row = await offlineDb()?.vaults.get(userId);
  if (!row) return false;
  if (rowHasPin(row)) return !row.pinOptIn;
  return Date.now() - checkedInAt > CHECK_IN_EVERY_MS;
}

/** Rehabify confirmed this phone (convex/offline.ts unlockDevice): renew the 14 days. */
export async function checkedIn(userId: string) {
  const db = offlineDb();
  if (!db || !usable(userId)) return;
  const row = await db.vaults.get(userId);
  if (!row) return;
  if (rowHasPin(row) && !row.pinOptIn) {
    await db.vaults.put(withoutPin(row));
    update({ hasPin: false });
  }
  if (state.hasPin) return;
  checkedInAt = Date.now();
  await keepOpen(userId);
}

/** Online, signed in (Settings): adds a PIN, or changes it. The saved data is kept. */
export async function setPin(userId: string, pin: string, secret: string) {
  if (!PIN_PATTERN.test(pin)) throw new Error('The PIN must be 4 to 6 digits');
  const db = offlineDb();
  const row = await db?.vaults.get(userId);
  if (!db || !row) throw new Error('Offline use isn’t set up on this phone yet');
  // Extractable only for this moment, to lock it with the PIN; what stays in memory isn't
  const key = await unwrapDataKey(row.wrappedByDevice, await keyFromDeviceSecret(secret, row.deviceSalt), true);
  const pinSalt = randomBytes(16);
  await db.vaults.put({
    ...row,
    pinSalt,
    pinIterations: PIN_ITERATIONS,
    wrappedByPin: await wrapDataKey(key, await keyFromPin(pin, pinSalt)),
    pinOptIn: true,
    failedAttempts: 0,
  });
  dataKey = await unwrapDataKey(row.wrappedByDevice, await keyFromDeviceSecret(secret, row.deviceSalt));
  update({ userId, status: 'unlocked', hasPin: true, failedAttempts: 0 });
  touch();
  await keepOpen(userId);
}

/** Online, signed in (Settings): removes the PIN. The saved data is kept. */
export async function removePin(userId: string, secret: string) {
  const db = offlineDb();
  const row = await db?.vaults.get(userId);
  if (!db || !row) throw new Error('Offline use isn’t set up on this phone yet');
  // Opening it with this phone's secret first proves the secret still fits
  dataKey = await unwrapDataKey(row.wrappedByDevice, await keyFromDeviceSecret(secret, row.deviceSalt));
  await db.vaults.put(withoutPin(row));
  checkedInAt = Date.now();
  update({ userId, status: 'unlocked', hasPin: false, failedAttempts: 0 });
  await keepOpen(userId);
}

export function lock() {
  dataKey = null;
  void forgetOpen(state.userId).catch(() => undefined);
  if (state.status === 'unlocked') update({ status: 'locked' });
}

/**
 * Removes one person's offline data from this phone (sign-out, switched-off phone, 10 wrong PINs).
 * `keepUnsent` (sign-out, another person signing in): changes not sent yet stay, still encrypted
 * and locked, with only what's needed to open them, and go out when this person signs in again.
 */
export async function wipeUser(userId: string, { keepUnsent = false }: { keepUnsent?: boolean } = {}) {
  const db = offlineDb();
  let kept = false;
  if (db) {
    await db.transaction('rw', [db.vaults, db.queries, db.unlocked, db.outbox], async () => {
      kept = keepUnsent && (await db.outbox.where('userId').equals(userId).count()) > 0;
      if (!kept) {
        await db.vaults.delete(userId);
        await db.outbox.where('userId').equals(userId).delete();
      }
      await db.queries.where('userId').equals(userId).delete();
      await db.unlocked.delete(userId);
    });
  }
  if (deviceSecret?.userId === userId) deviceSecret = null;
  if (state.userId === userId) {
    dataKey = null;
    openUntil = 0;
    update({ status: kept ? 'locked' : 'none', hasPin: kept && state.hasPin, failedAttempts: 0 });
  }
}

/**
 * Removes everyone's offline data (offline mode switched off, or "Reset offline data"). Changes
 * not sent yet are kept, still encrypted and locked, with what's needed to open them: they go out
 * when their author is next online with offline use on.
 */
export async function wipeAll() {
  dataKey = null;
  deviceSecret = null;
  openUntil = 0;
  // Nothing kept on this phone: nothing to open or delete
  if (typeof indexedDB === 'undefined' || !(await Dexie.exists('rehabify-vault').catch(() => true))) {
    update({ status: 'unknown', userId: null, hasPin: false, failedAttempts: 0, wipedForPins: false });
    return;
  }
  const db = offlineDb();
  const authors = db ? ((await db.outbox.orderBy('userId').uniqueKeys().catch(() => [])) as string[]) : [];
  if (db && authors.length > 0) {
    const keep = new Set(authors);
    await db.transaction('rw', [db.vaults, db.queries, db.unlocked], async () => {
      await db.queries.clear();
      await db.unlocked.clear();
      await db.vaults.filter((row) => !keep.has(row.userId)).delete();
    });
  } else {
    await deleteOfflineDb();
  }
  update({ status: 'unknown', userId: null, hasPin: false, failedAttempts: 0, wipedForPins: false });
}

// ---- Saved query answers (encrypted) ----

function usable(userId: string) {
  return dataKey !== null && state.status === 'unlocked' && state.userId === userId;
}

/** True while this person's vault is open, so their data can be read and written. */
export function vaultOpenFor(userId: string | null | undefined): userId is string {
  return typeof userId === 'string' && usable(userId);
}

/** Encrypts something of this person's (their vault must be open), bound to `recordKey`. */
export async function sealFor(userId: string, recordKey: string, value: Value): Promise<Sealed> {
  if (!usable(userId) || !dataKey) throw new Error('Offline data is locked');
  return seal(dataKey, recordKey, value);
}

/** Decrypts something of this person's; throws if locked, changed or not theirs. */
export async function openFor(userId: string, recordKey: string, sealed: Sealed): Promise<Value> {
  if (!usable(userId) || !dataKey) throw new Error('Offline data is locked');
  return open(dataKey, recordKey, sealed);
}

export async function saveAnswer(userId: string, key: string, value: Value) {
  const db = offlineDb();
  if (!db || !usable(userId) || !dataKey) return;
  const sealed = await seal(dataKey, key, value);
  await db.queries.put({ key, userId, savedAt: Date.now(), ...sealed });
}

/** Removes this person's answers saved up to `before`. */
export async function deleteAnswers(userId: string, before: number) {
  await offlineDb()?.queries.where('userId').equals(userId).filter((row) => row.savedAt <= before).delete();
}

/** The saved answer, or null (none saved, vault locked, or it no longer decrypts). */
export async function readAnswer(userId: string, key: string): Promise<{ value: Value; savedAt: number } | null> {
  const db = offlineDb();
  if (!db || !usable(userId) || !dataKey) return null;
  const row = await db.queries.get(key);
  if (!row || row.userId !== userId) return null;
  try {
    return { value: await open(dataKey, key, row), savedAt: row.savedAt };
  } catch {
    await db.queries.delete(key);
    return null;
  }
}

/** Every saved answer of this person, decrypted (on unlock; at most MAX_SAVED). */
export async function readAllAnswers(userId: string): Promise<Map<string, Value>> {
  const answers = new Map<string, Value>();
  const db = offlineDb();
  if (!db || !usable(userId) || !dataKey) return answers;
  const key = dataKey;
  const rows = await db.queries.where('userId').equals(userId).toArray();
  for (const row of rows) {
    try {
      answers.set(row.key, await open(key, row.key, row));
    } catch {
      await db.queries.delete(row.key);
    }
  }
  return answers;
}

/** Retention: drop old answers and keep the newest MAX_SAVED per person. */
async function prune(userId: string) {
  const db = offlineDb();
  if (!db) return;
  const cutoff = Date.now() - KEEP_MS;
  await db.queries
    .where('[userId+savedAt]')
    .between([userId, 0], [userId, cutoff])
    .delete();
  const count = await db.queries.where('userId').equals(userId).count();
  if (count > MAX_SAVED) {
    const oldest = await db.queries
      .where('[userId+savedAt]')
      .between([userId, 0], [userId, Infinity])
      .limit(count - MAX_SAVED)
      .primaryKeys();
    await db.queries.bulkDelete(oldest);
  }
}

// ---- Locking: a PIN after 12 hours unused; no PIN after 14 days without checking in ----

let lastActivity = Date.now();
let autoLockStarted = false;

function touch() {
  lastActivity = Date.now();
  // With a PIN and still in use: keep it open across page loads (written at most every 30 seconds)
  if (state.status === 'unlocked' && state.hasPin && state.userId && lastActivity - keptOpenAt > 30_000) {
    void keepOpen(state.userId).catch(() => undefined);
  }
}

export function startAutoLock() {
  if (autoLockStarted || typeof window === 'undefined') return;
  autoLockStarted = true;
  for (const type of ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const) {
    window.addEventListener(type, touch, { passive: true });
  }
  const check = () => {
    if (state.status !== 'unlocked') return;
    const due = state.hasPin ? Date.now() - lastActivity > PIN_LOCK_MS : openUntil > 0 && Date.now() > openUntil;
    if (due) lock();
  };
  // Back from the background after a long time: lock before anything shows
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  window.setInterval(check, 30_000);
}
