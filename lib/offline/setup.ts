'use client';

/**
 * Sets up offline use on this phone, silently: registers the phone with Rehabify for the signed-in
 * person (convex/offline.ts unlockDevice hands back this phone's secret) and creates their
 * encrypted copy (lib/offline/vault.ts). No PIN and no prompt. Runs when a portal opens online
 * (components/offline/OfflineGate.tsx), and from Settings if it didn't work.
 */
import { createVault, deviceId, forgetDeviceId, rememberDeviceSecret } from './vault';

export type UnlockResult = { status: 'ok'; secret: string } | { status: 'revoked' };
export type UnlockDevice = (args: { deviceId: string; label?: string }) => Promise<UnlockResult>;

/** After a failed try (no connection, too many devices), the portal waits this long before the next */
const PAUSE_MS = 10 * 60 * 1000;
const PAUSED_UNTIL_KEY = 'rh_offline_setup_paused_until';

/** What Settings › devices would show for this phone (the browser's own description). */
export function deviceLabel(): string {
  return navigator.userAgent.slice(0, 120);
}

export async function setUpOfflineUse(userId: string, unlockDevice: UnlockDevice): Promise<void> {
  if (!deviceId()) throw new Error('This browser can’t keep data for offline use.');
  let result = await unlockDevice({ deviceId: deviceId(), label: deviceLabel() });
  if (result.status === 'revoked') {
    // This phone's old registration was switched off: it starts again as a new phone
    forgetDeviceId();
    result = await unlockDevice({ deviceId: deviceId(), label: deviceLabel() });
  }
  if (result.status !== 'ok') throw new Error('Couldn’t set up offline use on this phone.');
  rememberDeviceSecret(userId, result.secret);
  await createVault(userId, result.secret);
  try {
    sessionStorage.removeItem(PAUSED_UNTIL_KEY);
  } catch {
    // Storage blocked: nothing was saved
  }
}

/** The portal's automatic set-up failed: it doesn't try again for a while (Settings still can). */
export function pauseSetup() {
  try {
    sessionStorage.setItem(PAUSED_UNTIL_KEY, String(Date.now() + PAUSE_MS));
  } catch {
    // Storage blocked: it tries again on the next page
  }
}

export function setupPaused(): boolean {
  try {
    return Number(sessionStorage.getItem(PAUSED_UNTIL_KEY) ?? 0) > Date.now();
  } catch {
    return false;
  }
}
