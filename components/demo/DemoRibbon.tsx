'use client'

import { useAuth } from '@clerk/nextjs'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { PlayCircle } from '@/components/icons'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const meRef = makeFunctionReference<'query', Record<string, never>, { isDemo: boolean } | null>('demo:me')

/**
 * A small "Demo account" ribbon on every page while a demo account is signed in (convex/demo.ts),
 * so nobody mistakes demo data or screenshots for real patients.
 */
export function DemoRibbon() {
  const { isSignedIn } = useAuth()
  const me = useQuery(meRef, isSignedIn ? {} : 'skip')
  if (!me?.isDemo) return null
  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-3 left-3 z-[60] inline-flex items-center gap-1.5 rounded-full bg-rh-lime px-3 py-1.5 text-xs font-semibold text-rh-ink shadow-soft"
    >
      <PlayCircle className="h-3.5 w-3.5" /> Demo account · made-up data
    </div>
  )
}
