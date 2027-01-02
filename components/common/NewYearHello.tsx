'use client'

/**
 * Confetti and "Happy New Year" once for each sign-in, 1 to 15 January (owner, 2 Jan 2027; dates in
 * lib/holiday.ts). For Rehabify Health only, not
 * Rehabify Learn (owner, 2 Jan). Never over a call, and never on the sign-in pages themselves.
 */

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth, useUser } from '@clerk/nextjs'
import { toast } from 'sonner'
import { isNewYearSeason } from '@/lib/holiday'

const KEY = 'rehabify:new-year'
const NOT_ON = /^\/(video-call|v|sign-in|sign-up|sso-callback|care|role-selection|learn)(\/|$)/

export function NewYearHello() {
  const { isSignedIn, sessionId } = useAuth()
  const { user } = useUser()
  const path = usePathname() ?? ''
  const quiet = NOT_ON.test(path)
  const name = user?.firstName
  const ready = Boolean(isSignedIn && sessionId && user)
  useEffect(() => {
    if (!ready || !sessionId || quiet || !isNewYearSeason()) return
    // Learn has its own address, where the path doesn't start with /learn
    if (window.location.hostname.toLowerCase().startsWith('learn.')) return
    try {
      if (localStorage.getItem(KEY) === sessionId) return
    } catch {
      // Without storage it would come back on every page
      return
    }
    // Once the page has settled, so it isn't lost behind a loading screen
    const timer = window.setTimeout(() => {
      localStorage.setItem(KEY, sessionId)
      toast(`Happy New Year${name ? `, ${name}` : ''}!`, { duration: 5000 })
      void import('canvas-confetti')
        .then(({ default: confetti }) => {
          const base = { colors: ['#00cd0f', '#ffe682', '#ff7a45', '#cfe6fa', '#ffffff'], disableForReducedMotion: true, zIndex: 9999, ticks: 260 }
          const sides = () => {
            void confetti({ ...base, particleCount: 70, angle: 60, spread: 65, startVelocity: 52, origin: { x: 0, y: 0.8 } })
            void confetti({ ...base, particleCount: 70, angle: 120, spread: 65, startVelocity: 52, origin: { x: 1, y: 0.8 } })
          }
          sides()
          window.setTimeout(() => void confetti({ ...base, particleCount: 90, spread: 120, startVelocity: 36, origin: { y: 0.45 } }), 350)
          window.setTimeout(sides, 900)
        })
        .catch(() => undefined)
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [ready, sessionId, quiet, name])
  return null
}
