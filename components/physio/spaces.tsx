'use client'

/**
 * A clinic's physio who also has a private practice works in one space at a time: the clinic, or
 * "My practice" (convex/helpers/physioSpace.ts keeps the records apart). This is everything they see
 * of it: the question that turns it on, the switcher, and the page shown when a link leads to a
 * patient in the other space. Physios who don't want it never see a switcher.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { ArrowLeftRight, Building2, Loader2, UserRound } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { cardClass, PatientDrawer, primaryButtonClass, secondaryButtonClass } from '@/components/patient/ui'
import { errorMessage } from '@/components/partners/portal/shared'
import { endPromptTurn, whenPromptTurn } from '@/lib/overlayTurn'
import { phoneOffline } from '@/lib/offline/connection'
import { caseloadChanged } from '@/lib/offline/caseload'
import { useOutbox } from '@/lib/offline/outbox'
import { forgetAnswers } from '@/lib/offline/savedAnswers'
import { lastSignedInUser } from '@/lib/offline/session'
import type { MySpaces, SpaceName } from '@/lib/physioSpaces'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const spacesRef = makeFunctionReference<'query', Record<string, never>, MySpaces | null>('physioSpaces:getMySpaces')
const switchRef = makeFunctionReference<'mutation', { to: SpaceName }, { open: SpaceName }>('physioSpaces:switchSpace')
const chooseRef = makeFunctionReference<'mutation', { wanted: boolean }, { status: 'on' | 'off' | 'review' | 'clinic_only' }>(
  'physioSpaces:choosePrivatePractice'
)
const locateRef = makeFunctionReference<'query', { patientId?: string; appointmentId?: string }, SpaceName | null>('physioSpaces:locate')

export const DOCUMENTS_HREF = '/dashboard/physiotherapist/settings/documents'
const OWN_NAME = 'My practice'

/** undefined while loading, null for anyone who isn't a clinic's physio. */
export function useMySpaces() {
  return useQuery(spacesRef, {})
}

/**
 * When the space changes (here or on another device), forget this phone's offline copies of the other
 * one: offline, a page must never show that space's patients. `space` comes from the live account.
 */
export function useForgetOtherSpace(space: SpaceName | null) {
  const last = useRef<SpaceName | null>(null)
  useEffect(() => {
    const userId = lastSignedInUser()
    if (!space || !userId) return
    const key = `rh_space_${userId}`
    let stored: string | null = null
    try {
      stored = localStorage.getItem(key)
      localStorage.setItem(key, space)
    } catch {
      // Storage blocked: this tab's own memory decides
    }
    const before = last.current ?? stored ?? 'clinic'
    last.current = space
    if (before === space) return
    caseloadChanged(userId)
    void forgetAnswers(userId)
  }, [space])
}

const nameOf = (spaces: MySpaces, space: SpaceName) => (space === 'own' ? OWN_NAME : spaces.clinicName)

/** Switches space, unless something still belongs to the open one. */
export function useSwitchSpace() {
  const change = useMutation(switchRef)
  const waiting = useOutbox().length
  const [busy, setBusy] = useState(false)
  const go = async (to: SpaceName, name: string) => {
    if (busy) return false
    if (phoneOffline()) {
      toast.error('You’re offline. Connect to the internet to switch.')
      return false
    }
    // Changes saved offline must reach this space's patients before the other one opens
    if (waiting > 0) {
      toast.error(`${waiting} change${waiting === 1 ? '' : 's'} still need${waiting === 1 ? 's' : ''} to be sent. Switch once ${waiting === 1 ? 'it’s' : 'they’re'} saved.`)
      return false
    }
    setBusy(true)
    try {
      await change({ to })
      playSound('success')
      toast.success(`You’re in ${name}`)
      return true
    } catch (error) {
      toast.error(errorMessage(error, 'Couldn’t switch. Please try again.'))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { go, busy }
}

/** King's Clinic ⇄ My practice. Only for physios who work both ways. */
export function SpaceSwitcher({ className }: { className?: string }) {
  const spaces = useMySpaces()
  const { go, busy } = useSwitchSpace()
  const router = useRouter()
  const pathname = usePathname()
  if (!spaces?.both) return null
  const select = async (space: SpaceName) => {
    // One patient's page belongs to the space they're leaving
    if ((await go(space, nameOf(spaces, space))) && /\/patients\/.+/.test(pathname ?? '')) router.push('/dashboard/physiotherapist')
  }
  return (
    <div role="radiogroup" aria-label="Where you’re working" className={cn('grid grid-cols-2 gap-1 rounded-2xl bg-pt-sunken p-1', className)}>
      {(['clinic', 'own'] as const).map((space) => {
        const selected = spaces.open === space
        const Icon = space === 'clinic' ? Building2 : UserRound
        const unread = selected ? 0 : spaces.otherUnread
        return (
          <button
            key={space}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${nameOf(spaces, space)}${unread ? `, ${unread} unread message${unread === 1 ? '' : 's'}` : ''}`}
            disabled={busy}
            title={nameOf(spaces, space)}
            onClick={() => !selected && void select(space)}
            className={cn(
              'relative flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-accent/50',
              selected ? 'bg-pt-surface text-pt-ink shadow-pt dark:shadow-none' : 'text-pt-muted hover:text-pt-ink'
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{nameOf(spaces, space)}</span>
            {unread > 0 && (
              <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-pt-accent px-1 text-center text-[9px] font-bold leading-4 text-[#06210a]">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

function Choice({ icon: Icon, title, body, selected, onSelect }: { icon: typeof Building2; title: string; body: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full items-start gap-3 rounded-2xl border-2 p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-accent/50',
        selected ? 'border-pt-ink' : 'border-pt-line hover:border-pt-line-strong'
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-pt-ink" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-pt-ink">{title}</span>
        <span className="mt-0.5 block text-sm text-pt-muted">{body}</span>
      </span>
    </button>
  )
}

/** The choice itself, in the pop-up and in Settings › How you work. */
export function PrivatePracticeChoice({ spaces, onDone }: { spaces: MySpaces; onDone?: () => void }) {
  const choose = useMutation(chooseRef)
  const saved = spaces.status === null ? null : spaces.status === 'on' || spaces.status === 'review'
  // Approved another way while waiting for the licence check: it can open now
  const readyToOpen = spaces.status === 'review' && !spaces.needsLicenceCheck
  const [picked, setPicked] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const value = picked ?? saved

  const save = async () => {
    if (value === null) return
    setSaving(true)
    try {
      const { status } = await choose({ wanted: value })
      playSound('success')
      toast.success(
        status === 'on'
          ? 'My practice is ready. Switch to it at the top of the menu.'
          : status === 'review'
            ? 'Almost there: send us your licence to check.'
            : 'Saved'
      )
      setPicked(null)
      // Waiting for a licence: keep the next step on screen
      if (status !== 'review') onDone?.()
    } catch (error) {
      playSound('error')
      toast.error(errorMessage(error, 'Couldn’t save that. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Do you also see your own private patients?" className="space-y-2.5">
        <Choice
          icon={Building2}
          title={`Just ${spaces.clinicName}`}
          body="You work with the clinic’s patients here."
          selected={value === false}
          onSelect={() => setPicked(false)}
        />
        <Choice
          icon={UserRound}
          title={`${spaces.clinicName} and my own practice`}
          body="You get a second space, My practice, for your private patients. You switch between the two."
          selected={value === true}
          onSelect={() => setPicked(true)}
        />
      </div>

      {value === true && (
        <ul className="list-disc space-y-1 rounded-2xl bg-pt-sunken py-3 pl-8 pr-4 text-[13px] text-pt-muted">
          <li>{spaces.clinicName} is told you have a private practice. They can’t see your private patients, notes or money.</li>
          <li>They see your private visits only as busy times, so nobody double-books you.</li>
          <li>The clinic’s plan covers its patients. My practice is on your own Free or Pro plan.</li>
          {spaces.needsLicenceCheck && <li>We check your licence before My practice opens.</li>}
        </ul>
      )}

      {spaces.status === 'review' && value === true && !readyToOpen ? (
        spaces.licenceSent ? (
          <p className="rounded-2xl bg-pt-green-bg px-4 py-3 text-sm text-pt-green-fg">We’re checking your licence. We’ll let you know when My practice opens.</p>
        ) : (
          <div className="space-y-3">
            {spaces.declinedNote && <p className="rounded-2xl bg-pt-rose-bg px-4 py-3 text-sm text-pt-rose-fg">Please fix this and send it again: {spaces.declinedNote}</p>}
            <Button asChild className={cn(primaryButtonClass, 'h-11 w-full')}>
              <Link href={DOCUMENTS_HREF} onClick={onDone}>
                Send my licence
              </Link>
            </Button>
            <p className="text-center text-xs text-pt-muted">Upload the file under “Also helpful”, then enter its number and expiry date at the top.</p>
          </div>
        )
      ) : (
        <Button className={cn(primaryButtonClass, 'h-11 w-full')} disabled={saving || value === null || (value === saved && !readyToOpen)} onClick={() => void save()}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {readyToOpen && value === true ? 'Open My practice' : 'Save'}
        </Button>
      )}
    </div>
  )
}

const TURN = 'private-practice-question'
const LATER_KEY = 'rehabify:private-practice-later'

/** Asked once on joining a clinic (and once of physios already in one). Closing it asks again next time. */
export function PrivatePracticeQuestion({ enabled }: { enabled: boolean }) {
  const spaces = useMySpaces()
  const [open, setOpen] = useState(false)
  const ask = enabled && spaces?.needsAnswer === true

  useEffect(() => {
    if (!ask) return
    try {
      if (sessionStorage.getItem(LATER_KEY)) return
    } catch {
      // Storage blocked: ask
    }
    let cancel = () => undefined as void
    const timer = window.setTimeout(() => {
      cancel = whenPromptTurn(TURN, () => setOpen(true))
    }, 1500)
    return () => {
      window.clearTimeout(timer)
      cancel()
    }
  }, [ask])

  // Leaving the page with it open must not block other prompts
  useEffect(() => () => endPromptTurn(TURN), [])

  const close = () => {
    setOpen(false)
    endPromptTurn(TURN)
    try {
      sessionStorage.setItem(LATER_KEY, '1')
    } catch {
      // Asked again on the next page load
    }
  }

  if (!spaces) return null
  return (
    <PatientDrawer
      open={open}
      onOpenChange={(next) => !next && close()}
      title="Do you also see your own private patients?"
      description="You can change this any time in Settings › How you work."
    >
      <PrivatePracticeChoice spaces={spaces} onDone={close} />
    </PatientDrawer>
  )
}

/** A notification or bookmark can lead to a patient in the other space: offer to switch, not an error. */
export function SpaceGate({ children }: { children: ReactNode }) {
  const spaces = useMySpaces()
  const params = useParams<{ patientId?: string }>()
  const search = useSearchParams()
  const patientId = params?.patientId ?? search?.get('patient') ?? search?.get('with') ?? undefined
  const appointmentId = search?.get('appointment') ?? undefined
  const elsewhere = useQuery(locateRef, spaces?.both && (patientId || appointmentId) ? { patientId, appointmentId } : 'skip')
  const { go, busy } = useSwitchSpace()
  if (!spaces || !elsewhere) return <>{children}</>
  const name = nameOf(spaces, elsewhere)
  return (
    <div className={cn(cardClass, 'mx-auto mt-10 max-w-md p-6 text-center')}>
      <ArrowLeftRight className="mx-auto h-6 w-6 text-pt-muted" />
      <h1 className="mt-3 text-lg font-semibold tracking-tight text-pt-ink">This is in {name}</h1>
      <p className="mt-1 text-sm text-pt-muted">
        You’re working in {nameOf(spaces, spaces.open)}. Switch to {name} to open it.
      </p>
      <Button className={cn(primaryButtonClass, 'mt-5 h-11 w-full')} disabled={busy} onClick={() => void go(elsewhere, name)}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Switch to {name}
      </Button>
      <Button asChild variant="ghost" className={cn(secondaryButtonClass, 'mt-2 h-11 w-full')}>
        <Link href="/dashboard/physiotherapist">Stay here</Link>
      </Button>
    </div>
  )
}
