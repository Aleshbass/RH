'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from 'convex/react'
import { useClerk } from '@clerk/nextjs'
import { Button } from '@/components/ui/button'
import { safeSignOut } from '@/lib/auth/safeSignOut'
import { securityStatusRef } from '@/components/admin/shell/AdminTwoFactorGate'

const KEY = 'rh_last_activity'
const WARN_MS = 60_000

/**
 * Signs staff out after no activity (Admin › Admin access › Security: minutes for the admin
 * console, and for clinician and clinic dashboards; 0 = never). Activity in any tab counts (shared
 * through localStorage). A minute before, a notice offers to stay signed in.
 */
export function IdleSignOut() {
  const status = useQuery(securityStatusRef, {})
  const { signOut } = useClerk()
  const minutes = status?.idleMinutes ?? 0
  const [warning, setWarning] = useState(false)
  const signingOut = useRef(false)

  useEffect(() => {
    if (!minutes) return
    const touch = () => {
      try {
        localStorage.setItem(KEY, String(Date.now()))
      } catch {
        // Private mode: this tab's own timer still works below
      }
      lastLocal.current = Date.now()
      setWarning(false)
    }
    const lastLocal = { current: Date.now() }
    touch()
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    let throttle = 0
    const onActivity = () => {
      const now = Date.now()
      if (now - throttle < 5000) return
      throttle = now
      touch()
    }
    for (const e of events) window.addEventListener(e, onActivity, { passive: true })
    const timer = setInterval(() => {
      let last = lastLocal.current
      try {
        last = Math.max(last, Number(localStorage.getItem(KEY) ?? 0))
      } catch {
        // ignore
      }
      const idle = Date.now() - last
      const limit = minutes * 60_000
      if (idle >= limit && !signingOut.current) {
        signingOut.current = true
        void safeSignOut(signOut, '/sign-in?reason=idle')
      } else if (idle >= limit - WARN_MS) {
        setWarning(true)
      } else {
        setWarning(false)
      }
    }, 10_000)
    return () => {
      clearInterval(timer)
      for (const e of events) window.removeEventListener(e, onActivity)
    }
  }, [minutes, signOut])

  if (!warning) return null
  return (
    <div role="alertdialog" aria-live="assertive" className="fixed inset-x-0 bottom-4 z-[100] mx-auto flex w-[min(28rem,calc(100%-2rem))] items-center gap-3 rounded-2xl bg-rh-ink px-4 py-3 text-sm text-white shadow-lg">
      <span className="flex-1">You’ll be signed out in a minute for safety, as nothing has happened for a while.</span>
      <Button size="sm" variant="secondary" onClick={() => {
        try {
          localStorage.setItem(KEY, String(Date.now()))
        } catch {
          // ignore
        }
        setWarning(false)
      }}>
        Stay signed in
      </Button>
    </div>
  )
}
