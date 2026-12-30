'use client'

/**
 * Clinical notes inside a visit's drawer, read-only: the note's sections, and the patient's
 * earlier notes to look back on before (or while) seeing them. Used on the physio schedule and the
 * clinic's Appointments, so a visit always opens with its documentation.
 */

import { useState } from 'react'
import { ChevronDown } from '@/components/icons'
import { StatusBadge } from '@/components/physio/ui'
import { NOTE_TYPE_LABELS } from '@/components/physio/notes/progress'
import { formatLagos } from '@/convex/helpers/lagosTime'
import { cn } from '@/lib/utils'
import { noteSections, type NoteTextFields } from './noteText'

export type ReadableNote = NoteTextFields & {
  _id: string
  appointmentId?: string
  sessionDate: number
  noteType: string
  mine?: boolean
  authorName?: string
  measures?: unknown[]
  voiceNote?: string | null
  attachments?: unknown[]
}

/** "Wed, 21 Oct", with the year once it isn't this year's. */
export function noteDay(at: number) {
  const thisYear = new Date(at).getFullYear() === new Date().getFullYear()
  return formatLagos(at, { weekday: 'short', day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) })
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** What a note holds besides text, e.g. "4 measures · voice note". */
function extrasOf(note: ReadableNote) {
  return [
    note.measures?.length ? plural(note.measures.length, 'measure') : null,
    note.voiceNote ? 'voice note' : null,
    note.attachments?.length ? plural(note.attachments.length, 'file') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function NoteBody({ note, clamp }: { note: ReadableNote; clamp?: boolean }) {
  const sections = noteSections(note)
  const extras = extrasOf(note)
  return (
    <div className="space-y-2.5">
      {sections.map(({ label, text }) => (
        <div key={label}>
          <p className="text-xs font-medium text-pt-muted">{label}</p>
          <p className={cn('mt-0.5 whitespace-pre-line break-words text-sm text-pt-ink', clamp && 'line-clamp-3')}>{text}</p>
        </div>
      ))}
      {sections.length === 0 && !extras && <p className="text-sm text-pt-muted">No written details.</p>}
      {extras && <p className="text-xs text-pt-muted">Also has {extras}, on the patient’s Notes tab.</p>}
    </div>
  )
}

/** Earlier notes, newest first. The first can start open. */
export function EarlierNotes({ notes, openFirst = false, max = 3 }: { notes: ReadableNote[]; openFirst?: boolean; max?: number }) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  return (
    <ul className="divide-y divide-pt-line overflow-hidden rounded-2xl border border-pt-line">
      {notes.slice(0, max).map((note, index) => {
        const open = toggled[note._id] ?? (openFirst && index === 0)
        const first = noteSections(note)[0]?.text.split('\n')[0]
        return (
          <li key={note._id}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setToggled((current) => ({ ...current, [note._id]: !open }))}
              className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-pt-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pt-ink/30"
            >
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-pt-ink">
                  {noteDay(note.sessionDate)}
                  <span className="text-xs font-normal text-pt-muted">
                    {NOTE_TYPE_LABELS[note.noteType] ?? 'Note'}
                    {note.mine === false && note.authorName ? ` by ${note.authorName}` : ''}
                  </span>
                </span>
                {!open && first && <span className="mt-0.5 block truncate text-xs text-pt-muted">{first}</span>}
              </span>
              <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-pt-muted transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="px-3.5 pb-3.5">
                <NoteBody note={note} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function NoteStateBadge({ state }: { state: 'final' | 'plan' | 'draft' | 'sending' }) {
  if (state === 'final') return <StatusBadge tone="green">Finalised</StatusBadge>
  if (state === 'sending') return <StatusBadge tone="amber">Waiting to send</StatusBadge>
  if (state === 'plan') return <StatusBadge tone="blue">Plan ready</StatusBadge>
  return <StatusBadge tone="amber">Not finalised</StatusBadge>
}
