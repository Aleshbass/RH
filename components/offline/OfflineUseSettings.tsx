'use client';

/**
 * Settings › "Use Rehabify without internet" on this phone. It's on by itself, with nothing to set
 * up: the pages someone opens are kept here, encrypted, and open without internet for 14 days after
 * the phone was last online. Here they can:
 * - add a PIN (for a shared phone): asked only when Rehabify opens offline after 12 hours unused
 *   (never online), 10 wrong PINs delete the copy; change or remove it again (online);
 * - turn it off on this phone (its copy is deleted; nothing on Rehabify changes), and back on.
 * Shown only to accounts that may use it (NEXT_PUBLIC_OFFLINE_MODE, the admin's pilot switch).
 * Turning off waits until changes kept on this phone have been sent, so nothing is stranded.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useMutation } from 'convex/react';
import { toast } from 'sonner';
import { Loader2, WifiOff } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { unlockDeviceRef } from '@/components/offline/OfflineBridge';
import { setOfflineOnThisPhone, useOfflineAvailable, useOfflineMode } from '@/lib/pwa';
import { unsentCount, useOutbox } from '@/lib/offline/outbox';
import { useOnline } from '@/lib/offline/session';
import { deviceLabel, setUpOfflineUse, type UnlockDevice } from '@/lib/offline/setup';
import { PIN_PATTERN, deviceId, rememberDeviceSecret, removePin, setPin, useVault } from '@/lib/offline/vault';

function Row({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700 dark:bg-white/[0.06] dark:text-neutral-200">
          <WifiOff className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-neutral-900 dark:text-white">{title}</p>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">{description}</p>
        </div>
      </div>
      {children ? <div className="flex flex-wrap gap-2 pl-12">{children}</div> : null}
    </div>
  );
}

/** This phone's secret from Rehabify (online, signed in): opens the saved data without the PIN. */
async function phoneSecret(unlockDevice: UnlockDevice, userId: string): Promise<string> {
  const id = deviceId();
  if (!id) throw new Error('This browser can’t keep data for offline use.');
  const result = await unlockDevice({ deviceId: id, label: deviceLabel() });
  if (result.status !== 'ok') throw new Error('This phone’s offline copy was switched off. Reload the page to set it up again.');
  rememberDeviceSecret(userId, result.secret);
  return result.secret;
}

function PinDialog({
  open,
  onOpenChange,
  userId,
  changing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  /** Replacing a PIN rather than adding the first one */
  changing: boolean;
}) {
  const unlockDevice = useMutation(unlockDeviceRef);
  const [pin, setPinValue] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPinValue('');
    setConfirm('');
    setError(null);
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!PIN_PATTERN.test(pin)) return setError('Use 4 to 6 digits.');
    if (pin !== confirm) return setError('The two PINs don’t match.');
    setBusy(true);
    setError(null);
    try {
      // The phone's own key from Rehabify opens the saved data, so an old PIN isn't needed
      await setPin(userId, pin, await phoneSecret(unlockDevice, userId));
      toast.success(changing ? 'PIN changed' : 'PIN added', {
        description: 'Rehabify asks for it when it opens without internet.',
      });
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Couldn’t save the PIN. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const pinInput = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={value}
        disabled={busy}
        onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className="h-11 text-center text-lg tracking-[0.4em]"
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogTitle>{changing ? 'Change your offline PIN' : 'Add an offline PIN'}</DialogTitle>
        <DialogDescription>
          {changing
            ? 'Choose a new 4–6 digit PIN. What’s saved on this phone stays.'
            : 'For a phone other people use. Rehabify asks for this 4–6 digit PIN only when it opens without internet after 12 hours unused. Online you’re never asked.'}
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {pinInput('offline-new-pin', 'New PIN', pin, setPinValue)}
          {pinInput('offline-confirm-pin', 'Type it again', confirm, setConfirm)}
          {error ? (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : changing ? 'Change PIN' : 'Add PIN'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shows its children (e.g. a settings panel holding OfflineUseSettings) only to accounts that may use offline. */
export function WhenOfflineAvailable({ children }: { children: React.ReactNode }) {
  return useOfflineAvailable() ? <>{children}</> : null;
}

export function OfflineUseSettings() {
  const available = useOfflineAvailable();
  const on = useOfflineMode();
  const vault = useVault();
  const online = useOnline();
  const outbox = useOutbox();
  const unlockDevice = useMutation(unlockDeviceRef);
  const [lockedUnsent, setLockedUnsent] = useState(0);
  const [confirmOff, setConfirmOff] = useState(false);
  const [pinDialog, setPinDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const userId = vault.userId;

  // Changes not sent yet: listed when the vault is open; only counted while it's locked
  useEffect(() => {
    if (!userId || vault.status !== 'locked') return setLockedUnsent(0);
    let cancelled = false;
    void unsentCount(userId).then((count) => !cancelled && setLockedUnsent(count));
    return () => {
      cancelled = true;
    };
  }, [userId, vault.status]);

  if (!available) return null;
  const unsent = vault.status === 'unlocked' ? outbox.length : lockedUnsent;

  async function run(action: () => Promise<void>, done: string, failed: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (caught) {
      toast.error(failed, { description: caught instanceof Error ? caught.message : 'Try again.' });
    } finally {
      setBusy(false);
    }
  }

  if (!on) {
    return (
      <Row
        title="Use Rehabify without internet"
        description="Off on this phone. Turn it on to keep the pages you open on this phone, encrypted, so they still open (and your changes are kept) when the network drops."
      >
        <Button className="h-10 rounded-xl" onClick={() => setOfflineOnThisPhone(true)}>
          Turn on
        </Button>
      </Row>
    );
  }

  if (vault.status === 'unknown') {
    return <Row title="Use Rehabify without internet" description="Checking this phone…" />;
  }

  if (vault.status === 'none') {
    return (
      <Row
        title="Use Rehabify without internet"
        description={
          online
            ? 'Getting this phone ready. It happens by itself in a moment; if it doesn’t, tap Set up now.'
            : 'Connect to the internet once to get this phone ready.'
        }
      >
        <Button
          className="h-10 rounded-xl"
          disabled={!online || !userId || busy}
          onClick={() =>
            userId &&
            void run(
              () => setUpOfflineUse(userId, unlockDevice),
              'This phone is ready to use without internet',
              'Couldn’t set up offline use'
            )
          }
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Set up now'}
        </Button>
      </Row>
    );
  }

  return (
    <>
      <Row
        title="Use Rehabify without internet"
        description={
          vault.hasPin
            ? 'On for this phone, locked with your PIN. Pages you open are kept here, encrypted. Online you’re never asked for it; without internet it’s asked only after 12 hours unused, and 10 wrong PINs delete what’s kept.'
            : 'On for this phone. Pages you open are kept here, encrypted, and open without internet for up to 14 days after you were last online. Keep a screen lock on your phone; if other people use it, add a PIN.'
        }
      >
        {vault.hasPin ? (
          <>
            <Button variant="outline" className="h-10 rounded-xl" disabled={!online || !userId || busy} onClick={() => setPinDialog(true)}>
              Change PIN
            </Button>
            <Button
              variant="outline"
              className="h-10 rounded-xl"
              disabled={!online || !userId || busy}
              onClick={() =>
                userId &&
                void run(
                  async () => removePin(userId, await phoneSecret(unlockDevice, userId)),
                  'PIN removed',
                  'Couldn’t remove the PIN'
                )
              }
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Remove PIN'}
            </Button>
          </>
        ) : (
          <Button variant="outline" className="h-10 rounded-xl" disabled={!online || !userId || busy} onClick={() => setPinDialog(true)}>
            Add a PIN
          </Button>
        )}
        <Button variant="ghost" className="h-10 rounded-xl text-neutral-600 dark:text-neutral-300" disabled={unsent > 0 || busy} onClick={() => setConfirmOff(true)}>
          Turn off on this phone
        </Button>
        {unsent > 0 && (
          <p className="w-full text-xs text-neutral-500 dark:text-neutral-400">
            {unsent === 1 ? '1 change on this phone hasn’t' : `${unsent} changes on this phone haven’t`} been sent yet. They go out on their own when you’re
            online; you can turn this off once they have.
          </p>
        )}
        {!online && <p className="w-full text-xs text-neutral-500">Adding, changing or removing a PIN needs internet.</p>}
      </Row>

      {userId ? <PinDialog open={pinDialog} onOpenChange={setPinDialog} userId={userId} changing={vault.hasPin} /> : null}

      <Dialog open={confirmOff} onOpenChange={setConfirmOff}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogTitle>Turn off offline use on this phone?</DialogTitle>
          <DialogDescription>
            Everything this phone keeps for offline use is deleted. Your records are safe on Rehabify, and you can turn it back on here any time.
          </DialogDescription>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => setConfirmOff(false)}>
              Keep it on
            </Button>
            <Button
              variant="destructive"
              className="h-11 flex-1 rounded-xl"
              onClick={() => {
                // OfflineBridge wipes this phone's copy and stored pages once it's off
                setOfflineOnThisPhone(false);
                setConfirmOff(false);
                toast.success('Offline use is off on this phone', { description: 'What it kept has been deleted.' });
              }}
            >
              Turn off
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
