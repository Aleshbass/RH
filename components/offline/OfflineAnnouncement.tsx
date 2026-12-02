'use client';

/**
 * One-time news (owner, 2 Dec 2026): Rehabify now works without internet. Physios, clinic teams
 * and patients each see it once, in their own words, with its picture, the first time they open
 * their portal online with offline use on. Once per account on any device (featureIntros), and
 * remembered on this phone too. It takes its turn after the welcome tours and the other prompts
 * that open on their own (lib/overlayTurn.ts). Opening it counts as seen.
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { Check } from '@/components/icons';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { primaryButtonClass } from '@/components/patient/ui';
import { OfflineIllustration } from '@/components/offline/OfflineIllustration';
import { useOfflineMode } from '@/lib/pwa';
import { useOnline } from '@/lib/offline/session';
import { endPromptTurn, whenPromptTurn } from '@/lib/overlayTurn';
import { cn } from '@/lib/utils';

export const OFFLINE_NEWS_KEY = 'offline_launch_2026_12';
/** Set on this phone once shown (offline tests set it too, so it never covers what they tap) */
export const OFFLINE_NEWS_SEEN_HERE = 'rh_offline_news_seen';
const TURN = 'offline-news';
/** A moment after the portal opens, so it never greets someone before the page has loaded */
const OPEN_AFTER_MS = 4_000;

const hasSeenRef = makeFunctionReference<'query', { key: string }, boolean>('featureIntros:hasSeen');
const markSeenRef = makeFunctionReference<'mutation', { key: string }, null>('featureIntros:markSeen');

type Portal = 'physio' | 'clinic' | 'patient';

function portalOf(pathname: string): Portal | null {
  if (pathname.startsWith('/dashboard/physiotherapist')) return 'physio';
  if (pathname.startsWith('/dashboard/clinic')) return 'clinic';
  if (pathname.startsWith('/dashboard/patient')) return 'patient';
  return null;
}

const COPY: Record<Portal, { title: string; body: string; points: string[]; settings: string }> = {
  physio: {
    title: 'Rehabify now works without internet',
    body: 'No signal at a home visit? Carry on as usual. What you do is kept on your phone, encrypted, and sends by itself when you’re back online.',
    points: [
      'Your 30 most recent patients are ready before you lose signal',
      'Write notes, update care plans, add exercises and take scores offline',
      'Each change sends once, by itself, when the signal returns',
    ],
    settings: '/dashboard/physiotherapist/settings/alerts',
  },
  clinic: {
    title: 'Your clinic now works without internet',
    body: 'When the network drops, Rehabify keeps going. What’s kept on this device is encrypted, and changes send by themselves when you’re back online.',
    points: [
      'Pages you’ve opened, like your patients and their records, still open offline',
      'Your clinicians keep writing notes, care plans and exercises offline',
      'Everything sends by itself when the connection is back',
    ],
    settings: '/dashboard/clinic/settings',
  },
  patient: {
    title: 'Your care plan now works without internet',
    body: 'No data or a weak signal? You can still follow your plan. It’s kept on your phone and reaches your physio by itself when you’re back online.',
    points: [
      'Do your exercises and tick them off with no signal',
      'Send your daily check-in any time',
      'Your physio sees it all once you’re online again',
    ],
    settings: '/dashboard/patient/settings',
  },
};

function seenOnThisPhone(): boolean {
  try {
    return window.localStorage.getItem(OFFLINE_NEWS_SEEN_HERE) === '1';
  } catch {
    return false;
  }
}

function rememberOnThisPhone() {
  try {
    window.localStorage.setItem(OFFLINE_NEWS_SEEN_HERE, '1');
  } catch {
    // Storage blocked: the account still remembers it (featureIntros)
  }
}

export function OfflineAnnouncement() {
  const portal = portalOf(usePathname() ?? '');
  const online = useOnline();
  const offlineMode = useOfflineMode();
  const { isAuthenticated } = useConvexAuth();
  const [localSeen] = useState(seenOnThisPhone);
  const ask = Boolean(portal) && online && offlineMode && isAuthenticated && !localSeen;
  const seen = useQuery(hasSeenRef, ask ? { key: OFFLINE_NEWS_KEY } : 'skip');
  const markSeen = useMutation(markSeenRef);
  const [open, setOpen] = useState(false);
  const shown = useRef(false);

  useEffect(() => {
    if (seen !== false || shown.current) return;
    let cancelTurn: () => void = () => undefined;
    const timer = window.setTimeout(() => {
      cancelTurn = whenPromptTurn(TURN, () => {
        if (shown.current) return;
        shown.current = true;
        rememberOnThisPhone();
        void markSeen({ key: OFFLINE_NEWS_KEY }).catch(() => undefined);
        setOpen(true);
      });
    }, OPEN_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      cancelTurn();
    };
  }, [seen, markSeen]);

  // Closed: the next prompt waiting its turn may open
  useEffect(() => {
    if (!open) endPromptTurn(TURN);
  }, [open]);
  useEffect(() => () => endPromptTurn(TURN), []);

  if (!portal) return null;
  const copy = COPY[portal];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* The close button sits on the (always light) picture: dark on a white disc in both themes */}
      <DialogContent className="max-w-md gap-0 overflow-hidden rounded-[1.75rem] border-pt-line bg-pt-surface p-0 sm:rounded-[1.75rem] [&>button]:rounded-full [&>button]:bg-white/90 [&>button]:p-1.5 [&>button]:text-[#0B1312] [&>button]:opacity-100">
        <div className="bg-[#EAF6E6]">
          <OfflineIllustration className="block h-auto w-full" />
        </div>
        <div className="px-6 pb-6 pt-5">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-pt-green-fg">New</p>
          <DialogTitle className="mt-1.5 text-xl font-semibold leading-snug text-pt-ink">{copy.title}</DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-relaxed text-pt-muted">{copy.body}</DialogDescription>
          <ul className="mt-4 space-y-2.5">
            {copy.points.map((point) => (
              <li key={point} className="flex gap-2.5 text-sm text-pt-ink">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pt-green-bg text-pt-green-fg">
                  <Check className="h-3 w-3" />
                </span>
                {point}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-pt-muted">
            Nothing to set up. If other people use this phone, you can add a PIN in{' '}
            <Link href={copy.settings} onClick={() => setOpen(false)} className="font-medium text-pt-ink underline underline-offset-2">
              Settings
            </Link>
            .
          </p>
          <button type="button" onClick={() => setOpen(false)} className={cn(primaryButtonClass, 'mt-5 h-11 w-full text-sm font-semibold')}>
            Got it
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
