'use client'
/**
 * Opens a demo account from Admin › Demo (convex/demo.ts): signs in with the one-time ticket in
 * the #fragment and goes to that account's dashboard. Where someone is already signed in, it
 * offers to sign them out first, because the ticket only works once.
 */
import { useEffect, useState } from 'react'
import { useAuth, useClerk, useSignIn } from '@clerk/nextjs'
import { Loader2, PlayCircle } from '@/components/icons'

type Ticket = { t: string; n: string }

const card = 'mx-auto mt-16 w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-soft ring-1 ring-black/[0.05] sm:p-8'
const primary =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-rh-ink px-5 text-sm font-semibold text-white transition hover:bg-rh-ink/90 disabled:opacity-60'
const secondary =
  'inline-flex h-11 w-full items-center justify-center rounded-full border border-black/10 px-5 text-sm font-semibold text-rh-ink transition hover:bg-black/[0.03]'

export default function OpenDemoPage() {
  const { isLoaded, isSignedIn } = useAuth()
  const { signOut } = useClerk()
  const { signIn, setActive, isLoaded: signInLoaded } = useSignIn()
  const [ticket, setTicket] = useState<Ticket | null | undefined>(undefined)
  const [state, setState] = useState<'idle' | 'opening' | 'failed'>('idle')

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1))
    const t = params.get('t')
    setTicket(t ? { t, n: params.get('n') || 'the demo account' } : null)
  }, [])

  useEffect(() => {
    if (!ticket || !isLoaded || isSignedIn || !signInLoaded || !signIn || !setActive || state !== 'idle') return
    setState('opening')
    void (async () => {
      try {
        const attempt = await signIn.create({ strategy: 'ticket', ticket: ticket.t })
        await setActive({ session: attempt.createdSessionId })
        window.history.replaceState(null, '', '/demo/open')
        window.location.replace('/role-selection')
      } catch {
        setState('failed')
      }
    })()
  }, [ticket, isLoaded, isSignedIn, signInLoaded, signIn, setActive, state])

  if (ticket === undefined || !isLoaded) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-neutral-400" />
      </main>
    )
  }

  if (!ticket || state === 'failed') {
    return (
      <main className="px-4">
        <div className={card}>
          <h1 className="text-xl font-semibold text-rh-ink">This demo link can&apos;t be used</h1>
          <p className="mt-2 text-sm text-neutral-600">Demo links work once, for 30 minutes. Make a new one in Admin › Demo.</p>
        </div>
      </main>
    )
  }

  if (isSignedIn && state === 'idle') {
    return (
      <main className="px-4">
        <div className={card}>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rh-lime text-rh-ink">
            <PlayCircle className="h-5 w-5" />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-rh-ink">Open the demo</h1>
          <p className="mt-2 text-sm leading-6 text-neutral-600">
            You&apos;re signed in here already. Sign out to open <strong className="text-rh-ink">{ticket.n}</strong>, or copy this link into a private window.
          </p>
          <div className="mt-6 space-y-2">
            <button type="button" className={primary} onClick={() => void signOut(() => window.location.reload())}>
              Sign out and open the demo
            </button>
            <button type="button" className={secondary} onClick={() => void navigator.clipboard.writeText(window.location.href)}>
              Copy link
            </button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-sm text-neutral-500">
      <Loader2 className="h-6 w-6 animate-spin" />
      Opening {ticket.n}…
    </main>
  )
}
