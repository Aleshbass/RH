'use client'

import { useEffect } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import type { Id } from '@/convex/_generated/dataModel'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const viewedRef = makeFunctionReference<'mutation', { patientId: Id<'users'>; context: string }, { logged: boolean }>('recordAccess:recordViewed')
const forPatientRef = makeFunctionReference<'query', { patientId: Id<'users'> }, { at: number; who: string; role: string; context: string }[]>(
  'recordAccess:forPatient'
)
const mineRef = makeFunctionReference<'query', Record<string, never>, { at: number; who: string; role: string; clinic: string | null }[] | null>(
  'recordAccess:myRecordAccess'
)

/** Notes that this patient's record was opened (convex/recordAccess.ts). Renders nothing. */
export function RecordViewLogger({ patientId, context }: { patientId: string | null | undefined; context: string }) {
  const viewed = useMutation(viewedRef)
  useEffect(() => {
    if (!patientId) return
    viewed({ patientId: patientId as Id<'users'>, context }).catch(() => undefined)
  }, [patientId, context, viewed])
  return null
}

/** Admin: who opened this patient's record, newest first. */
export function RecordAccessList({ patientId }: { patientId: Id<'users'> }) {
  const rows = useQuery(forPatientRef, { patientId })
  if (!rows) return null
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Who opened this record</p>
      {rows.length === 0 ? (
        <p className="text-sm text-neutral-500">Nobody yet, since record access started being logged.</p>
      ) : (
        <ul className="max-h-64 divide-y divide-black/[0.05] overflow-y-auto text-sm dark:divide-white/[0.06]">
          {rows.map((r, i) => (
            <li key={i} className="flex justify-between gap-3 py-1.5">
              <span>
                {r.who} <span className="text-xs text-neutral-500">({r.role.replace('_', ' ')}, {r.context.replace(/_/g, ' ')})</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-neutral-500">{format(r.at, 'd MMM yyyy, HH:mm')}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Patient settings: who on their care team (or at Rehabify) opened their record. */
export function MyRecordAccess() {
  const rows = useQuery(mineRef, {})
  if (!rows) return null
  return (
    <div className="space-y-2">
      <p className="text-sm text-pt-muted">Everyone who opened your record in the last 6 months. If something looks wrong, contact us.</p>
      {rows.length === 0 ? (
        <p className="text-sm text-pt-muted">Nobody yet.</p>
      ) : (
        <ul className="divide-y divide-pt-line text-sm">
          {rows.map((r, i) => (
            <li key={i} className="flex justify-between gap-3 py-2">
              <span className="text-pt-ink">
                {r.who}
                <span className="text-xs text-pt-muted">
                  {' '}
                  · {r.role}
                  {r.clinic ? `, ${r.clinic}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-pt-muted">{format(r.at, 'd MMM, HH:mm')}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
