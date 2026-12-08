'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@clerk/nextjs'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'

export const DEMO_SIGNUP_KEY = 'rh_demo_signup'
const MAX_AGE_MS = 3 * 60 * 60 * 1000

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const meRef = makeFunctionReference<'query', Record<string, never>, { isDemo: boolean } | null>('demo:me')
const claimRef = makeFunctionReference<'mutation', { code: string }, { claimed: boolean; reason?: string }>('demo:claimSignup')

function readCode(): string | null {
  try {
    const raw = localStorage.getItem(DEMO_SIGNUP_KEY)
    if (!raw) return null
    const { code, at } = JSON.parse(raw) as { code: string; at: number }
    if (!code || Date.now() - at > MAX_AGE_MS) {
      localStorage.removeItem(DEMO_SIGNUP_KEY)
      return null
    }
    return code
  } catch {
    return null
  }
}

/**
 * After a sign-up that started from a demo sign-up link (app/demo/signup), marks the new account
 * as a demo account as soon as it exists (convex/demo.ts claimSignup). Renders nothing.
 */
export function DemoSignupClaim() {
  const { isSignedIn } = useAuth()
  const me = useQuery(meRef, isSignedIn ? {} : 'skip')
  const claim = useMutation(claimRef)
  const tried = useRef(false)

  useEffect(() => {
    if (!isSignedIn || me === undefined || me === null || tried.current) return
    const code = readCode()
    if (!code) return
    if (me.isDemo) {
      localStorage.removeItem(DEMO_SIGNUP_KEY)
      return
    }
    tried.current = true
    claim({ code })
      .then((result) => {
        // Keep the code when this account isn't a new one (e.g. the presenter's own, before they sign out)
        if (result.claimed || result.reason === 'expired') localStorage.removeItem(DEMO_SIGNUP_KEY)
      })
      .catch(() => {
        tried.current = false
      })
  }, [isSignedIn, me, claim])

  return null
}
