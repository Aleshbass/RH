'use client'
/**
 * A demo sign-up link from Admin › Demo (convex/demo.ts): remembers the code in this browser and
 * goes to the normal sign-up, so the whole sign-up and onboarding can be shown. The account made
 * is marked as a demo account (components/demo/DemoSignupClaim.tsx) and deleted at the next reset.
 */
import { useEffect, useState } from 'react'
import { useAuth, useClerk } from '@clerk/nextjs'
import { Loader2, PlayCircle } from '@/components/icons'
import { DEMO_SIGNUP_KEY } from '@/components/demo/DemoSignupClaim'

const card = 'mx-auto mt-16 w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-soft ring-1 ring-black/[0.05] sm:p-8'
const primary =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-rh-ink px-5 text-sm font-semibold text-white transition hover:bg-rh-ink/90'

export default function DemoSignupPage() {
  const { isLoaded, isSignedIn } = useAuth()
  const { signOut } = useClerk()
  const [code, setCode] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    const c = new URLSearchParams(window.location.hash.slice(1)).get('c')
    if (c) {
      try {
        localStorage.setItem(DEMO_SIGNUP_KEY, JSON.stringify({ code: c, at: Date.now() }))
      } catch {
        // Private browsing without storage: the account just won't be marked
      }
      window.history.replaceState(null, '', '/demo/signup')
    }
    setCode(c)
  }, [])

  useEffect(() => {
    if (code && isLoaded && !isSignedIn) window.location.replace('/sign-up')
  }, [code, isLoaded, isSignedIn])

  if (code === undefined || !isLoaded || (code && !isSignedIn)) {
    return (
      <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-sm text-neutral-500">
        <Loader2 className="h-6 w-6 animate-spin" />
        Opening sign-up…
      </main>
    )
  }

  return (
    <main className="px-4">
      <div className={card}>
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rh-lime text-rh-ink">
          <PlayCircle className="h-5 w-5" />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-rh-ink">{code ? 'Sign out to show sign-up' : 'This demo link can’t be used'}</h1>
        <p className="mt-2 text-sm leading-6 text-neutral-600">
          {code
            ? 'You’re signed in here. Sign out (or use a private window) and the sign-up starts. The account you make is a demo account and is deleted at the next reset.'
            : 'Make a new sign-up link in Admin › Demo.'}
        </p>
        {code && (
          <button type="button" className={`${primary} mt-6`} onClick={() => void signOut(() => window.location.replace('/sign-up'))}>
            Sign out and start sign-up
          </button>
        )}
      </div>
    </main>
  )
}
