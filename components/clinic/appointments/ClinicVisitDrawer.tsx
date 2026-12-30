'use client'

/**
 * A visit on the clinic's calendar, opened (clinic feedback, 30 Dec 2026): who, when and where,
 * how their session package stands, and the notes for this visit and the ones before it. Notes are
 * read-only here; the clinician writes them from their own schedule. Everything else the clinic
 * can do with the visit is under More.
 */

import { useMemo, type ReactNode } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CalendarDays, CheckCircle2, ClipboardList, MapPin, Stethoscope, Video } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { PackageStrip } from '@/components/clinic/packages/SessionBalance'
import { EarlierNotes, NoteBody, NoteStateBadge, type ReadableNote } from '@/components/physio/notes/VisitNotes'
import { DetailRow, PhysioDrawer, primaryButtonClass, secondaryButtonClass } from '@/components/physio/ui'
import { Quiet } from '@/components/physio/schedule/shared'
import { lagosShortDate, lagosTimeRange } from '@/convex/helpers/lagosTime'
import { cn } from '@/lib/utils'

// By name: the generated api type is at TypeScript's depth limit
const notesRef = makeFunctionReference<'query', { patientId: Id<'users'> }, ReadableNote[]>('physioCare:getClinicalNotes')

export type ClinicVisit = {
  _id: string
  patientId: string
  patientName: string
  clinicianName: string
  startTime: number
  endTime: number
  video: boolean
  /** The address for a visit away from the clinic, or the join link */
  place: ReactNode
  room: string | null
  service: string | null
  note: string | null
}

function VisitDocumentation({ visit }: { visit: ClinicVisit }) {
  const notes = useQuery(notesRef, { patientId: visit.patientId as Id<'users'> })
  const [own, earlier] = useMemo(() => {
    const all = notes ?? []
    return [all.filter((n) => n.appointmentId === visit._id), all.filter((n) => n.appointmentId !== visit._id && n.sessionDate < visit.endTime)]
  }, [notes, visit._id, visit.endTime])

  return (
    <section aria-label="Notes" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight text-pt-ink">Session note</h3>
        {own.length > 0 && <NoteStateBadge state="final" />}
      </div>
      {notes === undefined ? (
        <Skeleton className="h-16 rounded-2xl bg-pt-sunken" />
      ) : own.length > 0 ? (
        own.map((note) => (
          <div key={note._id} className="rounded-2xl border border-pt-line p-3.5">
            {note.authorName && <p className="mb-2 text-xs text-pt-muted">By {note.authorName}</p>}
            <NoteBody note={note} />
          </div>
        ))
      ) : (
        <p className="text-sm text-pt-muted">
          {visit.startTime > Date.now()
            ? `${visit.clinicianName} can plan this visit now and finalise the note after it.`
            : `${visit.clinicianName} hasn’t finalised a note for this visit yet.`}
        </p>
      )}
      {earlier.length > 0 && (
        <>
          <h3 className="pt-1 text-[15px] font-semibold tracking-tight text-pt-ink">Earlier notes</h3>
          <EarlierNotes notes={earlier} />
        </>
      )}
    </section>
  )
}

export function ClinicVisitDrawer({
  visit,
  open,
  onOpenChange,
  badges,
  more,
  onAttended,
}: {
  /** Kept while the drawer slides closed */
  visit: ClinicVisit | null
  open: boolean
  onOpenChange: (open: boolean) => void
  badges: ReactNode
  /** The visit's other actions (reschedule, cancel, room…) */
  more: ReactNode
  /** Set when the visit has started and can be marked attended */
  onAttended: (() => void) | null
}) {
  const { canUse } = useClinicAccess()
  if (!visit) return null
  const recordHref = `/dashboard/clinic/patients/${visit.patientId}`
  const seesNotes = canUse('patients')

  return (
    <PhysioDrawer
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-lg"
      title={visit.patientName}
      description={`${lagosShortDate(visit.startTime)}, ${lagosTimeRange(visit.startTime, visit.endTime)}`}
      footer={
        <div className="space-y-2">
          {onAttended && (
            <Button className={cn(primaryButtonClass, 'h-11 w-full')} onClick={onAttended}>
              <CheckCircle2 className="mr-2 h-4 w-4" />
              Mark attended
            </Button>
          )}
          <div className={cn('grid gap-2', seesNotes ? 'grid-cols-2' : 'grid-cols-1')}>
            {more}
            {seesNotes && (
              <Button asChild className={cn(onAttended ? secondaryButtonClass : primaryButtonClass, 'h-11')}>
                <Link href={recordHref}>Open patient</Link>
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {badges}
        </div>
        <Quiet>
          <PackageStrip
            patientId={visit.patientId as Id<'users'>}
            patientName={visit.patientName}
            href={seesNotes && canUse('billing') ? `${recordHref}?tab=payments` : undefined}
          />
        </Quiet>
        {seesNotes && (
          <Quiet>
            <VisitDocumentation key={visit._id} visit={visit} />
          </Quiet>
        )}
        <div className="divide-y divide-pt-line rounded-2xl border border-pt-line px-3">
          <DetailRow icon={Stethoscope} label="Clinician">
            {visit.clinicianName}
          </DetailRow>
          <DetailRow icon={visit.video ? Video : MapPin} label={visit.video ? 'Video call' : 'Where'}>
            {visit.place}
            {visit.room && <span className="block text-pt-muted">{visit.room}</span>}
          </DetailRow>
          {visit.service && (
            <DetailRow icon={CalendarDays} label="Visit type">
              {visit.service}
            </DetailRow>
          )}
          {visit.note && (
            <DetailRow icon={ClipboardList} label="Booking note">
              <span className="whitespace-pre-line">{visit.note}</span>
            </DetailRow>
          )}
        </div>
      </div>
    </PhysioDrawer>
  )
}
