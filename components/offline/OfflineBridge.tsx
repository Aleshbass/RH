'use client';

/**
 * Keeps the offline vault (lib/offline/vault.ts) in step with sign-in. Mounted once in the root
 * layout, inside Clerk and Convex.
 * - Offline mode off (master switch, this account not in the pilot, or off on this phone): nothing
 *   is kept on the phone; turning it off wipes what was there (also the kill switch for data).
 * - Online and signed in: the account's pilot switch is read (pilot mode only); a locked vault
 *   opens silently with this phone's secret from Convex; an open one checks in hourly (renewing
 *   its 14 days offline); a phone that was switched off remotely sends what's waiting, then wipes
 *   its copy. Setting offline use up is the portals' job (components/offline/OfflineGate.tsx).
 * - Offline: the last person's vault is found, so it opens (or asks for its PIN, if it has one).
 */
import { useEffect } from 'react';
import { useConvex, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { ConnectionBanner } from '@/components/offline/ConnectionBanner';
import { offlineModeOn, setOfflinePilot, useOfflineMode } from '@/lib/pwa';
import { lastSignedInUser, useOfflineSession } from '@/lib/offline/session';
import { deviceLabel, type UnlockResult } from '@/lib/offline/setup';
import { startOutboxSync, syncNow, type SyncClient } from '@/lib/offline/sync';
import { downloadCaseload, type CaseloadClient } from '@/lib/offline/caseload';
import {
  checkInDue,
  checkedIn,
  deviceId,
  forgetDeviceId,
  loadVault,
  rememberDeviceSecret,
  startAutoLock,
  unlockWithDevice,
  useVault,
  wipeAll,
  wipeUser,
} from '@/lib/offline/vault';

// By name: the generated api type is at TypeScript's depth limit (TS2589)
export const unlockDeviceRef = makeFunctionReference<'mutation', { deviceId: string; label?: string }, UnlockResult>(
  'offline:unlockDevice'
);
const myUserRef = makeFunctionReference<'query', Record<string, never>, { offlinePilot?: boolean; role?: string } | null>(
  'users:getMyUser'
);

const PILOT_MODE = process.env.NEXT_PUBLIC_OFFLINE_MODE === 'pilot';

export default function OfflineBridge() {
  const session = useOfflineSession();
  const vault = useVault();
  const offlineMode = useOfflineMode();
  const { isAuthenticated } = useConvexAuth();
  const unlockDevice = useMutation(unlockDeviceRef);
  const convex = useConvex();
  const signedInUser = session.mode === 'online' ? session.userId : null;

  // Changes kept on this phone go out whenever it's online, unlocked and signed in as their author
  useEffect(() => {
    const client = convex as unknown as Partial<SyncClient>;
    if (typeof client.signedInUser === 'function') startOutboxSync(client as SyncClient);
  }, [convex]);

  // Clerk loaded with nobody signed in: answers given without sign-in may show (and redirect)
  const signedOut = session.mode === 'online' && !session.userId;
  useEffect(() => {
    if (signedOut) (convex as unknown as { noteSignedOut?: () => void }).noteSignedOut?.();
  }, [signedOut, convex]);
  // Pilot: the account's switch, read live whenever someone is signed in online (and the role, for
  // keeping a physio's recent patients ahead of time)
  const me = useQuery(myUserRef, (PILOT_MODE || offlineMode) && signedInUser && isAuthenticated ? {} : 'skip');

  useEffect(() => {
    if (!PILOT_MODE || !signedInUser || !isAuthenticated || me === undefined || me === null) return;
    setOfflinePilot(me.offlinePilot === true);
  }, [signedInUser, isAuthenticated, me]);

  // Effects read offlineModeOn() itself, not `offlineMode`: while a page starts up that value is
  // briefly "off" (the server can't see this phone's pilot switch), and wiping on it would erase
  // a pilot user's offline copy on every page load
  useEffect(() => {
    if (!offlineModeOn()) {
      void wipeAll().catch(() => undefined);
      return;
    }
    startAutoLock();
  }, [offlineMode]);

  // Online: open a locked vault without the PIN (after 14 days unchecked, or a PIN's 5-minute
  // lock), or check in with an open one (hourly; removes a PIN from when one was compulsory)
  useEffect(() => {
    if (!offlineModeOn() || !signedInUser || !isAuthenticated) return;
    let cancelled = false;
    (async () => {
      const status = await loadVault(signedInUser);
      // Nothing kept here yet: the portal sets it up
      if (cancelled || status === 'none' || status === 'unknown') return;
      if (status === 'unlocked' && !(await checkInDue(signedInUser))) return;
      const id = deviceId();
      if (!id || cancelled) return;
      const result = await unlockDevice({ deviceId: id, label: deviceLabel() });
      if (cancelled) return;
      if (result.status === 'revoked') {
        // Switched off: what's waiting goes out first (the person is signed in), then the copy goes
        if (status === 'unlocked') await syncNow().catch(() => undefined);
        await wipeUser(signedInUser);
        forgetDeviceId();
        return;
      }
      rememberDeviceSecret(signedInUser, result.secret);
      if (status === 'unlocked') await checkedIn(signedInUser);
      // Locked with a secret the server no longer has: start again (the data is all on the server)
      else if (!(await unlockWithDevice(signedInUser, result.secret))) await wipeUser(signedInUser);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [offlineMode, signedInUser, isAuthenticated, vault.status, unlockDevice]);

  // A physio's recent patients kept on the phone ahead of time once offline use is set up
  // (lib/offline/caseload.ts: right after set-up, then at most every 12 hours), a little after
  // the page has loaded so it stays quick
  const isPhysio = me?.role === 'physiotherapist';
  useEffect(() => {
    if (!isPhysio || !offlineModeOn() || !signedInUser || !isAuthenticated || vault.status !== 'unlocked' || vault.userId !== signedInUser) return;
    const timer = window.setTimeout(() => {
      const client = convex as unknown as Partial<CaseloadClient>;
      if (typeof client.liveQuery === 'function' && typeof client.signedInUser === 'function') {
        void downloadCaseload(client as CaseloadClient).catch(() => undefined);
      }
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [isPhysio, offlineMode, signedInUser, isAuthenticated, vault.status, vault.userId, convex]);

  // Offline (or still loading): find the last person's vault, so it opens (or asks for its PIN)
  useEffect(() => {
    if (!offlineModeOn() || session.mode === 'online') return;
    const last = lastSignedInUser();
    if (last) void loadVault(last).catch(() => undefined);
  }, [offlineMode, session.mode]);

  // "You're offline" / "Reconnecting", for everyone, on every page
  return <ConnectionBanner />;
}
