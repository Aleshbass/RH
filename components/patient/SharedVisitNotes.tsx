'use client'

import { useState } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { ChevronRight } from '@/components/icons'
import { cn } from '@/lib/utils'
import { Panel } from '@/components/patient/ui'

type SharedNote = {
  _id: string
  sessionDate: number
  kind: string
  clinician: string
  assessment: string | null
  goals: string | null
  treatment: string | null
  plan: string | null
  discharge: boolean
  message: string | null
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const mineRef = makeFunctionReference<'query', Record<string, never>, SharedNote[]>('visitNotesShared:mySharedNotes')

/** Records › From your physio: visit notes the physio shared (convex/visitNotesShared.ts). Hidden when there are none. */
export function SharedVisitNotes() {
  const notes = useQuery(mineRef, {})
  const [open, setOpen] = useState<string | null>(null)
  if (!notes || notes.length === 0) return null
  const current = open ?? notes[0]._id
  return (
    <Panel id="visit-notes" title="From your physio" description="Notes your physio shared after your visits." className="scroll-mt-24">
      <ul className="divide-y divide-pt-line">
        {notes.map((n) => {
          const isOpen = current === n._id
          const parts: [string, string | null][] = [
            ['What your physio found', n.assessment],
            ['Your goals', n.goals],
            [n.discharge ? 'Summary' : 'What was done', n.treatment],
            [n.discharge ? 'Advice for home' : 'The plan', n.plan],
          ]
          return (
            <li key={n._id} className="py-1">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? '' : n._id)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-pt-hover"
              >
                <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-pt-muted transition-transform', isOpen && 'rotate-90')} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-pt-ink">{n.kind}</span>
                  <span className="block text-xs text-pt-muted">
                    {format(n.sessionDate, 'EEE d MMM yyyy')} · {n.clinician}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="space-y-3 px-1 pb-3 pl-7">
                  {n.message && <p className="whitespace-pre-line rounded-xl bg-pt-sunken p-3 text-sm text-pt-ink">{n.message}</p>}
                  <dl className="space-y-2.5">
                    {parts
                      .filter(([, value]) => value && value.trim())
                      .map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">{label}</dt>
                          <dd className="mt-0.5 whitespace-pre-line text-sm text-pt-ink">{value}</dd>
                        </div>
                      ))}
                  </dl>
                  <p className="text-xs text-pt-muted">Questions about it? Message your physio. Your full record is in Settings › Download your data.</p>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
