'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useMutation } from 'convex/react'
import { makeFunctionReference } from 'convex/server'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const recordOpenRef = makeFunctionReference<'mutation', { sendId: string }, { ok: boolean }>('nudges:recordOpen')

/**
 * A physio opened Rehabify from a nudge: the link carries ?nudge=<id> (convex/nudges.ts). Counts
 * the tap once, then takes the parameter off the address so a reload or a shared link doesn't
 * count again. Other parameters (e.g. ?note=new&appointment=…) stay.
 */
export function NudgeOpenTracker() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const record = useMutation(recordOpenRef)
  const done = useRef<string | null>(null)
  const sendId = params.get('nudge')

  useEffect(() => {
    if (!sendId || done.current === sendId) return
    done.current = sendId
    void record({ sendId }).catch(() => undefined)
    const rest = new URLSearchParams(params.toString())
    rest.delete('nudge')
    const query = rest.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }, [sendId, params, pathname, record, router])

  return null
}
