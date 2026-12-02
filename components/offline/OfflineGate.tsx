'use client';

/**
 * Wraps each portal (physio, clinic, patient).
 * - Online and signed in: offline use sets itself up on this phone, silently (no PIN, no prompt),
 *   and the "works without internet" news shows once (components/offline/OfflineAnnouncement.tsx).
 * - Offline: what's saved on this phone opens straight away. With a PIN (optional, Settings) a
 *   locked copy asks for it first; without one, a copy not checked in for 14 days waits for internet.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useConvexAuth, useMutation } from 'convex/react';
import { Button } from '@/components/ui/button';
import { Loader2, Lock, WifiOff } from '@/components/icons';
import { primaryButtonClass, secondaryButtonClass } from '@/components/patient/ui';
import { unlockDeviceRef } from '@/components/offline/OfflineBridge';
import { OfflineAnnouncement } from '@/components/offline/OfflineAnnouncement';
import { SyncStatus } from '@/components/offline/SyncStatus';
import { useOfflineMode } from '@/lib/pwa';
import { lastSignedInUser, useOfflineSession, useOnline } from '@/lib/offline/session';
import { pauseSetup, setUpOfflineUse, setupPaused } from '@/lib/offline/setup';
import { MAX_PIN_ATTEMPTS, PIN_PATTERN, unlockWithPin, useVault } from '@/lib/offline/vault';
import { cn } from '@/lib/utils';

/** Set-up waits this long after the portal opens, so opening it stays quick */
const SETUP_DELAY_MS = 2_000;
/**
 * A failed set-up is tried again after these waits (a sign-in still settling, a dropped
 * connection), then left for a while (lib/offline/setup.ts pauseSetup)
 */
const SETUP_RETRY_MS = [5_000, 20_000, 60_000];

export function OfflineGate({ children }: { children: ReactNode }) {
  const session = useOfflineSession();
  const online = useOnline();
  const vault = useVault();
  const offlineMode = useOfflineMode();
  if (!offlineMode) return <>{children}</>;
  if (session.mode === 'offline' && !session.unlocked) {
    return vault.hasPin ? <PinUnlockScreen userId={session.userId} /> : <OfflineUnavailable reason="expired" />;
  }
  // Offline with nothing saved on this phone (never set up, or just wiped): say so, instead of a
  // loading screen that would never finish
  if (session.mode === 'loading' && !online && (vault.status === 'none' || !lastSignedInUser())) {
    return <OfflineUnavailable reason={vault.wipedForPins ? 'wiped' : 'none'} />;
  }
  return (
    <>
      {children}
      {session.mode === 'online' && session.userId ? (
        <>
          <OfflineAutoSetup userId={session.userId} />
          {/* "Rehabify now works without internet", once per account */}
          <OfflineAnnouncement />
        </>
      ) : null}
      {/* Offline use is set up and open: being offline, and changes waiting to be sent */}
      {vault.status === 'unlocked' ? <SyncStatus /> : null}
    </>
  );
}

/** Online and signed in with nothing kept on this phone yet: sets up offline use, silently. */
function OfflineAutoSetup({ userId }: { userId: string }) {
  const vault = useVault();
  const online = useOnline();
  const { isAuthenticated } = useConvexAuth();
  const unlockDevice = useMutation(unlockDeviceRef);
  const needsSetup = vault.userId === userId && vault.status === 'none';

  useEffect(() => {
    if (!needsSetup || !online || !isAuthenticated || setupPaused()) return;
    let cancelled = false;
    let timer = 0;
    const attempt = (retry: number) => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        // Fails quietly: tried again a few times, then later (Settings says how it stands)
        void setUpOfflineUse(userId, unlockDevice).catch(() => {
          if (cancelled) return;
          if (retry < SETUP_RETRY_MS.length) attempt(retry + 1);
          else pauseSetup();
        });
      }, retry === 0 ? SETUP_DELAY_MS : SETUP_RETRY_MS[retry - 1]);
    };
    attempt(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsSetup, online, isAuthenticated, userId, unlockDevice]);

  return null;
}

function PinField({
  id,
  label,
  value,
  onChange,
  autoFocus,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  return (
    <label htmlFor={id} className="block text-left">
      <span className="text-sm font-medium text-pt-ink">{label}</span>
      <input
        id={id}
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={6}
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
        className="mt-1.5 w-full rounded-xl border border-pt-line-strong bg-pt-surface px-4 py-3 text-center text-2xl tracking-[0.5em] text-pt-ink outline-none focus:border-pt-primary disabled:opacity-60"
      />
    </label>
  );
}

function OfflineCard({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-pt-canvas px-4 py-10">
      <div className="w-full max-w-sm rounded-3xl border border-pt-line bg-pt-surface p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-pt-hover text-pt-ink">{icon}</div>
        {children}
      </div>
    </div>
  );
}

/** Offline, with a PIN added in Settings: the PIN opens the data saved on this phone. */
function PinUnlockScreen({ userId }: { userId: string }) {
  const vault = useVault();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const left = MAX_PIN_ATTEMPTS - vault.failedAttempts;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!PIN_PATTERN.test(pin) || busy) return;
    setBusy(true);
    setMessage(null);
    // After the 10th wrong PIN the data is wiped and OfflineGate shows why
    const result = await unlockWithPin(userId, pin).catch(() => 'wrong' as const);
    setBusy(false);
    setPin('');
    if (result === 'wrong') setMessage('That PIN isn’t right.');
  }

  return (
    <OfflineCard icon={<Lock className="h-5 w-5" />}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-pt-ink">You’re offline</h1>
          <p className="mt-1 text-sm text-pt-muted">Enter your PIN to open what’s saved on this phone.</p>
        </div>
        <PinField id="offline-pin" label="PIN" value={pin} onChange={setPin} autoFocus disabled={busy} />
        {message ? (
          <p role="alert" className="text-sm text-pt-rose-fg">
            {message} {left <= 3 ? `${left} ${left === 1 ? 'try' : 'tries'} left before the saved data is removed.` : null}
          </p>
        ) : null}
        <Button type="submit" disabled={!PIN_PATTERN.test(pin) || busy} className={cn(primaryButtonClass, 'h-12 w-full')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Unlock'}
        </Button>
        <p className="text-xs text-pt-muted">
          Forgot your PIN? Connect to the internet: Rehabify opens as usual, and you can change or remove the PIN in Settings.
        </p>
      </form>
    </OfflineCard>
  );
}

/**
 * Offline and nothing can open: nothing saved on this phone yet ("none"), a copy without a PIN
 * that's locked (not checked in for 14 days, or its owner signed out with changes still to send:
 * "expired"), or one removed after too many wrong PINs ("wiped").
 */
function OfflineUnavailable({ reason }: { reason: 'none' | 'expired' | 'wiped' }) {
  const copy = {
    none: {
      title: 'You’re offline',
      body: 'Nothing is saved on this phone for offline use yet. Connect to the internet to carry on: Rehabify then keeps what you open, so it works without internet next time.',
    },
    expired: {
      title: 'You’re offline',
      body: 'To keep it safe, what’s saved on this phone opens offline only within 14 days of being online and signed in. Connect to the internet to carry on. Nothing is lost.',
    },
    wiped: {
      title: 'Offline data removed',
      body: `After ${MAX_PIN_ATTEMPTS} wrong PINs, the data saved on this phone was removed to keep it safe. Nothing is lost: connect to the internet and sign in to carry on.`,
    },
  }[reason];
  return (
    <OfflineCard icon={<WifiOff className="h-5 w-5" />}>
      <h1 className="mt-4 text-xl font-semibold text-pt-ink">{copy.title}</h1>
      <p className="mt-2 text-sm text-pt-muted">{copy.body}</p>
      <Button type="button" onClick={() => window.location.reload()} className={cn(secondaryButtonClass, 'mt-5 h-11 w-full')}>
        Try again
      </Button>
    </OfflineCard>
  );
}
