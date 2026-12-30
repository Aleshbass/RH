'use client'

/**
 * One visit, in a drawer: its notes first, when and where, its status explained, and everything the
 * physio can do with it (join, accept, decline, suggest another time, cancel, mark done or no-show).
 *
 * The visit's note is one document from start to finish (clinic feedback, 30 Dec 2026):
 * - before the visit: look back on earlier notes and write the plan (physioCare.saveVisitDraft)
 * - from 15 minutes before it: change the plan to what happened, keep it as a draft or finalise it
 * - finalised: it's on the patient's record, and opens here to change, never a second copy
 * Only its author sees a plan or draft, and it counts for nothing until it's finalised.
 *
 * A Rehabify patient's request is accepted with an invoice: the physio picks the service from
 * Rehabify's list (seeing only their payout, never the patient's price) and the patient pays to
 * confirm.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { makeFunctionReference } from 'convex/server'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Home,
  Loader2,
  MapPin,
  MessageSquare,
  Mic,
  NotebookPen,
  Receipt,
  User,
  UserX,
  Video,
  X,
} from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { hasPendingProposal, isOpenAppointment } from '@/convex/helpers/appointmentStatus'
import { lagosDate, lagosDateTime, lagosShortDate, lagosTime, lagosTimeRange } from '@/convex/helpers/lagosTime'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { PatientSlotPicker } from '@/components/patient/PatientAppointmentBookingModal'
import { isVideoVisit, meetingLinkOf } from '@/components/appointments/appointment-ui'
import {
  DetailRow,
  EmptyState,
  fieldClass,
  IconChip,
  InfoTip,
  PhysioDrawer,
  primaryButtonClass,
  secondaryButtonClass,
  StatusBadge,
} from '@/components/physio/ui'
import { formatKobo } from '@/lib/rehabify-services'
import { useMutationUntyped } from '@/lib/convexUntyped'
import { useMutation, useQuery } from 'convex/react'
import { scribeApi } from '@/components/physio/notes/scribe/scribeApi'
import { useOfflineWrite, type WriteResult } from '@/lib/offline/offlineWrite'
import { useOutbox } from '@/lib/offline/outbox'
import { useOnline } from '@/lib/offline/session'
import { isEditableNoteType } from '@/components/physio/notes/progress'
import { EarlierNotes, NoteStateBadge, noteDay, type ReadableNote } from '@/components/physio/notes/VisitNotes'
import { filledText } from '@/components/physio/notes/noteText'
import { NewTag } from '@/components/common/NewTag'
import { playSound } from '@/lib/sounds'
import { ChargeFeeDrawer } from '@/components/clinic/policies/ChargeFeeDrawer'
import type { FeeTarget } from '@/components/clinic/policies/ChargeFeeDrawer'
import { cn } from '@/lib/utils'
import { Choice, HomeVisitFields, earningsFor, suggestService, useRehabifyServices, type HomeVisit, type ScheduleService } from './rehabifyServices'
import { JoinVideoButton } from './JoinVideoButton'
import { VisitSafetyCard } from '@/components/visit-safety/VisitSafetyCard'
import { SessionPackageCard } from '@/components/sessions/SessionTag'
import {
  asLike,
  minutesOf,
  needsMyAnswer,
  patientName,
  Quiet,
  readableError,
  scheduleApi,
  useNow,
  videoJoin,
  visitStatus,
  type PhysioAppointment,
} from './shared'

export type View = 'details' | 'invoice' | 'propose' | 'decline' | 'cancel' | 'note'

/** When visit plans went live: the "New" tag shows for 72 hours from here (components/common/NewTag.tsx). */
const VISIT_PLANS_SINCE = '2026-12-30T05:00:00Z'
/** The note can be written up from here on (Join opens then too); earlier, the visit is planned */
const WRITE_UP_BEFORE_MS = 15 * 60_000

/** A note as getClinicalNotes returns it: what the visit's quick note reads and changes. */
type VisitNote = ReadableNote & { editedAt?: number | null }
/** The visit's plan or unfinished note, as getVisitDraft returns it. */
type VisitDraft = {
  toCheck: string
  subjectiveAssessment: string
  objectiveAssessment: string
  diagnosis: string
  treatmentAdministered: string
  planForNextSession: string
  createdAt: number
  updatedAt: number
}
type DraftFields = Omit<VisitDraft, 'createdAt' | 'updatedAt'>
// The same arguments as the patient's note drawer, so the copy kept on the phone offline is found
const getClinicalNotesRef = makeFunctionReference<'query', { patientId: Id<'users'> }, VisitNote[]>('physioCare:getClinicalNotes')
const getVisitDraftRef = makeFunctionReference<'query', { appointmentId: Id<'appointments'> }, VisitDraft | null>('physioCare:getVisitDraft')
const saveVisitDraftRef = makeFunctionReference<'mutation', { appointmentId: Id<'appointments'> } & DraftFields, { saved: boolean }>(
  'physioCare:saveVisitDraft'
)
const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** The note as it's typed: reminders, then the note's sections. */
type NoteText = { check: string; did: string; how: string; plan: string; found: string; assess: string }
const BLANK: NoteText = { check: '', did: '', how: '', plan: '', found: '', assess: '' }
const NOTE_KEYS = ['did', 'how', 'plan', 'found', 'assess'] as const
const sameText = (a: NoteText, b: NoteText, keys: readonly (keyof NoteText)[]) => keys.every((key) => a[key].trim() === b[key].trim())
const fromSections = (note: { [K in keyof DraftFields]?: unknown }): NoteText => ({
  check: textOf(note.toCheck),
  did: textOf(note.treatmentAdministered),
  how: textOf(note.subjectiveAssessment),
  plan: textOf(note.planForNextSession),
  found: textOf(note.objectiveAssessment),
  assess: textOf(note.diagnosis),
})
type Slot = { start: number; end: number; duration: number }

const PHYSIO = '/dashboard/physiotherapist'

export function AppointmentDrawer({
  appointment,
  open: isOpen,
  onOpenChange,
  startWith = 'details',
}: {
  /** Kept while the drawer slides closed, so its content doesn't vanish mid-animation. */
  appointment: PhysioAppointment | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Open straight on the note (e.g. "Write notes" from a past visit). */
  startWith?: View
}) {
  const now = useNow(30_000)
  const router = useRouter()
  const [view, setView] = useState<View>(startWith)
  const [busy, setBusy] = useState<string | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [message, setMessage] = useState('')
  const [note, setNote] = useState<NoteText>(BLANK)
  const [showMore, setShowMore] = useState(false)
  const [service, setService] = useState<ScheduleService | null>(null)
  const [visit, setVisit] = useState<HomeVisit | null>(null)
  const [address, setAddress] = useState('')
  const [feeFor, setFeeFor] = useState<FeeTarget | null>(null)

  const updateStatus = useMutationUntyped(scheduleApi.appointments.updateAppointmentStatus)
  const propose = useMutationUntyped(scheduleApi.appointments.proposeNewTime)
  const rebook = useMutationUntyped(scheduleApi.rehabifyFollowUps.rebookMissedVisit)
  // Offline, the note is kept on this phone and sent when back online
  const addNote = useOfflineWrite('noteAdd')
  const updateNote = useOfflineWrite('noteUpdate')
  const saveDraft = useMutation(saveVisitDraftRef)
  const scribeAccess = useQuery(scribeApi.access, {})
  // The physio's note on this visit, if they wrote one: the visit opens it to change instead of a
  // blank form (writing again used to save copies). Newest first; deleted notes never come back.
  const notesResult = useQuery(getClinicalNotesRef, isOpen && appointment ? { patientId: appointment.patientId as Id<'users'> } : 'skip')
  const online = useOnline()
  const outbox = useOutbox()
  const visitNotes = useMemo(
    () => (notesResult ?? []).filter((n) => n.mine !== false && n.appointmentId === appointment?._id && isEditableNoteType(n.noteType)),
    [notesResult, appointment?._id]
  )
  const existing = visitNotes[0] ?? null
  // Written or changed on this phone offline and not sent yet: saving again replaces that change
  const waitingAdd = appointment ? outbox.find((c) => c.kind === 'noteAdd' && c.args.appointmentId === appointment._id) : undefined
  const waitingEdit = existing ? outbox.find((c) => c.kind === 'noteUpdate' && c.args.noteId === existing._id) : undefined
  const draftResult = useQuery(getVisitDraftRef, isOpen && appointment ? { appointmentId: appointment._id as Id<'appointments'> } : 'skip')
  const visitDraft = existing || waitingAdd ? null : (draftResult ?? null)
  // Online, wait to know whether there's a note before writing one (offline, a saved copy or nothing)
  const notesLoading = isOpen && online && (notesResult === undefined || draftResult === undefined)
  const earlierNotes = useMemo(() => {
    const own = new Set(visitNotes.map((n) => n._id))
    return (notesResult ?? []).filter((n) => !own.has(n._id) && n.sessionDate < (appointment?.endTime ?? 0))
  }, [notesResult, visitNotes, appointment?.endTime])
  const saved = useMemo(() => {
    if (existing) {
      const from = waitingEdit?.args as Record<string, unknown> | undefined
      const own = fromSections(existing)
      // An edit leaves out the parts it doesn't change (the assessment): those stay as they are
      const text = from ? { ...fromSections(from), assess: from.diagnosis === undefined ? own.assess : textOf(from.diagnosis) } : own
      return { key: existing._id as string, text }
    }
    if (waitingAdd) return { key: waitingAdd.id, text: fromSections(waitingAdd.args) }
    if (visitDraft) return { key: 'draft', text: fromSections(visitDraft) }
    return null
  }, [existing, waitingAdd, waitingEdit, visitDraft])
  const prefilledFor = useRef<string | null>(null)
  const acceptWithInvoice = useMutationUntyped(scheduleApi.rehabifyFollowUps.acceptRequestWithInvoice)

  // A Rehabify Care patient's request: the services it's invoiced from (with the physio's payouts).
  // The server decides per patient, so it also covers Rehabify patients an independent physio kept.
  const needsInvoice = Boolean(appointment?.needsInvoice)
  const invoicing = isOpen && needsInvoice
  const { zones, services, coveredZones, loading: servicesLoading } = useRehabifyServices(invoicing ? appointment?.patientId : null)

  const id = appointment?._id
  // Fresh each time it opens (not while it slides closed)
  useEffect(() => {
    if (!isOpen) return
    setView(startWith)
    setSlot(null)
    setMessage('')
    setNote(BLANK)
    setShowMore(false)
    prefilledFor.current = null
    setService(null)
    setVisit(null)
    setAddress(appointment?.location ?? '')
  }, [id, startWith, isOpen])

  // The note on this visit opens with its wording, to change (once each time the drawer opens)
  useEffect(() => {
    if (!isOpen || view !== 'note' || !saved || prefilledFor.current === saved.key) return
    prefilledFor.current = saved.key
    // Never over what's been typed already (e.g. offline, before the note was known)
    setNote((current) => (sameText(current, BLANK, [...NOTE_KEYS, 'check']) ? saved.text : current))
    if (saved.text.found.trim() || saved.text.assess.trim()) setShowMore(true)
  }, [isOpen, view, saved])

  // Start the invoice on what the patient asked for, and on their area if their address names one
  useEffect(() => {
    if (view !== 'invoice' || service || !appointment) return
    const pick = suggestService(services, { serviceType: appointment.serviceType, home: !isVideoVisit(asLike(appointment)) })
    if (pick) setService(pick)
  }, [view, service, services, appointment])
  useEffect(() => {
    if (view !== 'invoice' || visit || service?.mode !== 'home' || !appointment?.location) return
    const text = appointment.location.toLowerCase()
    for (const zone of coveredZones) {
      const area = zone.areas.find((a) => text.includes(a.toLowerCase()))
      if (area) {
        setVisit({ zoneId: zone.id, area })
        return
      }
    }
  }, [view, visit, service, coveredZones, appointment])

  if (!appointment) return null

  const name = patientName(appointment)
  const first = name.split(' ')[0]
  const status = visitStatus(appointment, now)
  const open = isOpenAppointment(appointment.status)
  const upcoming = appointment.startTime > now
  const started = appointment.startTime <= now
  // Paid through Rehabify: a missed visit is rebooked free, even after it was marked a no-show or done
  const paid = Boolean((appointment as { paidThroughRehabify?: boolean }).paidThroughRehabify)
  const closedMissed = paid && started && (appointment.status === 'no_show' || appointment.status === 'completed')
  const paidMissed = paid && started && (open || closedMissed)
  const answer = needsMyAnswer(appointment, now)
  const join = videoJoin(appointment, now)
  const video = isVideoVisit(asLike(appointment))
  // Every online visit that's still to come shows Join: live in its window, greyed out before
  const joinButton = video && !answer && join.kind !== 'none' ? <JoinVideoButton join={join} size="lg" label="Join video call" /> : null
  const minutes = minutesOf(appointment)
  const patientHref = `${PHYSIO}/patients/${appointment.patientId}`

  const run = async (key: string, action: () => Promise<unknown>, done: string, sound: Parameters<typeof playSound>[0], next?: () => void) => {
    setBusy(key)
    try {
      const result = await action()
      playSound(sound)
      // Kept on this phone (offline): it's sent when the connection is back
      if ((result as WriteResult<unknown> | undefined)?.queued === true) {
        toast.success(done, { description: 'Saved on this phone. It’s sent when you’re back online.' })
      } else {
        toast.success(done)
      }
      next?.()
    } catch (error) {
      playSound('error')
      toast.error(readableError(error, 'That didn’t work. Please try again.'))
    } finally {
      setBusy(null)
    }
  }

  const setStatus = (key: string, value: 'confirmed' | 'completed' | 'no_show' | 'cancelled_by_therapist', done: string, sound: Parameters<typeof playSound>[0], next?: () => void, reason?: string) =>
    run(
      key,
      () => updateStatus({ appointmentId: appointment._id as Id<'appointments'>, status: value, cancellationReason: reason }),
      done,
      sound,
      next
    )

  const close = () => onOpenChange(false)

  // ─── The visit's note: a plan before it, then the note itself ───
  const finalised = Boolean(existing || waitingAdd)
  const cancelled = appointment.status === 'cancelled_by_patient' || appointment.status === 'cancelled_by_therapist'
  const writeUp = appointment.status === 'completed' || appointment.startTime - WRITE_UP_BEFORE_MS <= now
  // Written before the visit and not touched since: still a plan, not a record of what happened
  const stillPlan = Boolean(visitDraft && visitDraft.updatedAt < appointment.startTime - WRITE_UP_BEFORE_MS)
  const savedText = saved?.text ?? BLANK
  const changed = !sameText(note, savedText, finalised ? NOTE_KEYS : [...NOTE_KEYS, 'check'])
  const draftFields = (): DraftFields => ({
    toCheck: note.check,
    treatmentAdministered: note.did,
    subjectiveAssessment: note.how,
    planForNextSession: note.plan,
    objectiveAssessment: note.found,
    diagnosis: note.assess,
  })
  const storeDraft = () => saveDraft({ appointmentId: appointment._id as Id<'appointments'>, ...draftFields() })

  /**
   * Leaving the note with changes: an unfinished one is kept as a draft, so nothing typed is lost.
   * A finalised note (or no internet) can't be kept that way, so it asks. False: stay here.
   */
  const keepBeforeLeaving = async (): Promise<boolean> => {
    if (view !== 'note' || !changed || notesLoading) return true
    if (finalised || !online || cancelled) {
      return window.confirm(
        finalised ? 'Leave without saving your changes to this note?' : 'You’re offline, so this can’t be kept as a draft. Leave without saving it?'
      )
    }
    setBusy('draft')
    try {
      const { saved: kept } = await storeDraft()
      toast.success(!kept ? 'Plan removed' : writeUp ? 'Kept as a draft. Finalise it when you’re ready.' : 'Plan saved')
      return true
    } catch (error) {
      playSound('error')
      toast.error(readableError(error, 'This couldn’t be saved. Please try again.'))
      return false
    } finally {
      setBusy(null)
    }
  }
  const leave = async () => {
    if (busy === null && (await keepBeforeLeaving())) close()
  }
  /** To the patient's page, with what's typed here kept first (the full editor picks it up). */
  const goTo = async (href: string) => {
    if (busy !== null || !(await keepBeforeLeaving())) return
    close()
    router.push(href)
  }

  let body: ReactNode
  let footer: ReactNode
  let title = name
  let description: ReactNode = `${appointment.serviceType || 'Session'} · ${minutes} min`

  if (view === 'details' || (view === 'invoice' && !needsInvoice)) {
    const hasLink = Boolean(meetingLinkOf(asLike(appointment)))
    const place = video ? (
      <span className="inline-flex flex-wrap items-center gap-1">
        {join.kind === 'open'
          ? 'Video call · ready to join'
          : open && !hasLink && appointment.endTime > now
            ? 'Video call · link made once it’s confirmed'
            : join.kind === 'soon'
              ? `Video call · Join opens at ${lagosTime(join.opensAt)}`
              : 'Video call'}
        {join.kind !== 'none' && (
          <InfoTip>The private link is on your Schedule and the patient’s dashboard. Join opens 15 minutes before the start and stays open until the end.</InfoTip>
        )}
      </span>
    ) : appointment.location ? (
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(appointment.location)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="underline-offset-2 hover:underline"
      >
        {appointment.location}
      </a>
    ) : (
      'In person'
    )

    body = (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <StatusBadge tone={status.tone} dot>
            {status.label}
          </StatusBadge>
          {/* Checked in by the clinic's front desk */}
          {appointment.arrivedAt && (appointment.status === 'scheduled' || appointment.status === 'confirmed') && (
            <StatusBadge tone="green">
              Arrived {new Date(appointment.arrivedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            </StatusBadge>
          )}
          <InfoTip label="What this status means">{status.explain}</InfoTip>
        </div>
        {!answer && (!cancelled || finalised) && (
          <section className="rounded-2xl border border-pt-line p-4" aria-label="Session note">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-semibold tracking-tight text-pt-ink">{writeUp || finalised ? 'Session note' : 'Plan for this visit'}</h3>
              {waitingAdd && !existing ? (
                <NoteStateBadge state="sending" />
              ) : existing ? (
                <NoteStateBadge state="final" />
              ) : visitDraft ? (
                <NoteStateBadge state={stillPlan || !writeUp ? 'plan' : 'draft'} />
              ) : null}
              <NewTag since={VISIT_PLANS_SINCE} />
            </div>
            {notesLoading ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-pt-muted">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading notes…
              </p>
            ) : saved ? (
              <div className="mt-2 space-y-2">
                {(
                  [
                    ['To check', finalised ? '' : saved.text.check],
                    [finalised || (writeUp && !stillPlan) ? 'Treatment' : 'Treatment plan', saved.text.did],
                    ['How they are', saved.text.how],
                    ['Findings', saved.text.found],
                    ['Assessment', saved.text.assess],
                    ['Next time', saved.text.plan],
                  ] as const
                )
                  .map(([label, text]) => [label, filledText(text)] as const)
                  .filter(([, text]) => text)
                  .slice(0, 3)
                  .map(([label, text]) => (
                    <div key={label}>
                      <p className="text-xs font-medium text-pt-muted">{label}</p>
                      <p className="line-clamp-3 whitespace-pre-line break-words text-sm text-pt-ink">{text}</p>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="mt-1 text-sm text-pt-muted">
                {writeUp ? 'No note for this visit yet.' : `Look back on ${first}’s notes and write what you plan to do. You’ll finish the same note after the visit.`}
              </p>
            )}
            {!notesLoading && (
              <Button className={cn(saved ? secondaryButtonClass : primaryButtonClass, 'mt-3 h-11 w-full')} onClick={() => setView('note')}>
                <NotebookPen className="mr-2 h-4 w-4" />
                {finalised ? 'Open note' : !writeUp ? (visitDraft ? 'Change plan' : 'Plan this visit') : visitDraft ? 'Finish the note' : 'Write the note'}
              </Button>
            )}
          </section>
        )}
        {!answer && earlierNotes.length > 0 && (
          <section aria-label="Earlier notes">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold tracking-tight text-pt-ink">Earlier notes</h3>
              <Link href={`${patientHref}?tab=notes`} onClick={close} className="inline-flex min-h-10 items-center text-sm font-medium text-pt-ink underline-offset-2 hover:underline">
                See all
              </Link>
            </div>
            <EarlierNotes notes={earlierNotes} />
          </section>
        )}
        {answer && needsInvoice && (
          <div className="flex gap-2.5 rounded-2xl bg-pt-blue-bg p-3.5 text-sm text-pt-blue-fg">
            <Receipt className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Paid visit. {first} came through Rehabify, so when you accept you pick the service from Rehabify’s price list and they get the
              invoice. It’s confirmed once they pay.
            </span>
          </div>
        )}
        <div className="divide-y divide-pt-line rounded-2xl border border-pt-line px-3">
          <DetailRow icon={CalendarDays} label="When">
            {lagosDate(appointment.startTime)}
            <span className="block font-semibold tabular-nums">{lagosTimeRange(appointment.startTime, appointment.endTime)}</span>
          </DetailRow>
          <DetailRow icon={video ? Video : MapPin} label={video ? 'Video call' : 'Where'}>
            {place}
          </DetailRow>
          <DetailRow icon={User} label="Patient">
            <Link href={patientHref} onClick={close} className="font-medium underline-offset-2 hover:underline">
              {name}
            </Link>
          </DetailRow>
          {appointment.notesForTherapist && (
            <DetailRow icon={ClipboardList} label="Your note">
              <span className="whitespace-pre-line">{appointment.notesForTherapist}</span>
            </DetailRow>
          )}
        </div>
        {/* Paid sessions: "Session 3 of 10", what's left, and when to sell the next package */}
        {!answer && <SessionPackageCard appointmentId={appointment._id} renewHref={`${patientHref}?tab=payments`} />}
        {/* Home visits: "On my way", the door code check-in, "Left safely" and the help button */}
        {!video && !answer && (
          <Quiet>
            <VisitSafetyCard appointmentId={appointment._id} patientFirstName={first} />
          </Quiet>
        )}
        {hasPendingProposal(asLike(appointment), now) && appointment.proposedStartTime && (
          <p className="rounded-2xl bg-pt-blue-bg p-3 text-sm text-pt-blue-fg">
            You suggested {lagosDateTime(appointment.proposedStartTime)}. Waiting for {first} to answer.
          </p>
        )}
        {open && upcoming && !answer && (
          <div className="flex flex-wrap gap-2">
            <Button className={cn(secondaryButtonClass, 'h-10')} onClick={() => setView('propose')}>
              <Clock className="mr-2 h-4 w-4" />
              Suggest another time
            </Button>
            <Button variant="ghost" className="h-10 rounded-xl text-pt-rose-fg hover:bg-pt-rose-bg hover:text-pt-rose-fg" onClick={() => setView('cancel')}>
              Cancel visit
            </Button>
          </div>
        )}
        {appointment.status === 'completed' && closedMissed && (
          <Button variant="ghost" className="h-10 rounded-xl text-pt-ink" onClick={() => setView('propose')}>
            <CalendarDays className="mr-2 h-4 w-4" />
            Didn’t happen? Rebook free
          </Button>
        )}
      </div>
    )

    if (answer && needsInvoice) {
      footer = (
        <div className="space-y-2">
          <Button className={cn(primaryButtonClass, 'h-11 w-full')} disabled={busy !== null} onClick={() => setView('invoice')}>
            <Receipt className="mr-2 h-4 w-4" />
            Accept &amp; send invoice
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button className={cn(secondaryButtonClass, 'h-11')} disabled={busy !== null} onClick={() => setView('decline')}>
              <X className="mr-1.5 h-4 w-4" />
              Decline
            </Button>
            <Button className={cn(secondaryButtonClass, 'h-11')} disabled={busy !== null} onClick={() => setView('propose')}>
              Other time
            </Button>
          </div>
        </div>
      )
    } else if (answer) {
      footer = (
        <div className="grid grid-cols-3 gap-2">
          <Button className={cn(secondaryButtonClass, 'h-11')} disabled={busy !== null} onClick={() => setView('decline')}>
            <X className="mr-1.5 h-4 w-4" />
            Decline
          </Button>
          <Button className={cn(secondaryButtonClass, 'h-11')} disabled={busy !== null} onClick={() => setView('propose')}>
            Other time
          </Button>
          <Button
            className={cn(primaryButtonClass, 'h-11')}
            disabled={busy !== null}
            onClick={() => void setStatus('accept', 'confirmed', `Confirmed. ${first} has been told.`, 'booked', close)}
          >
            <Check className="mr-1.5 h-4 w-4" />
            Accept
          </Button>
        </div>
      )
    } else if (open && started) {
      footer = (
        <div className="space-y-2">
          {joinButton}
          {/* The session didn't happen: rebook it. A paid visit keeps its payment. */}
          <Button className={cn(paid ? primaryButtonClass : secondaryButtonClass, 'h-11 w-full')} disabled={busy !== null} onClick={() => setView('propose')}>
            <CalendarDays className="mr-2 h-4 w-4" />
            {paid ? 'Missed it? Rebook free' : 'Missed it? Pick a new time'}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button
              className={cn(secondaryButtonClass, 'h-11')}
              disabled={busy !== null}
              onClick={() => void setStatus('noshow', 'no_show', 'Marked as a no-show.', 'reject', close)}
            >
              <UserX className="mr-1.5 h-4 w-4" />
              No-show
            </Button>
            <Button
              className={cn(primaryButtonClass, 'h-11')}
              disabled={busy !== null}
              onClick={() => void setStatus('done', 'completed', 'Marked as done.', 'success', () => setView('note'))}
            >
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
              Mark done
            </Button>
          </div>
        </div>
      )
    } else if (joinButton) {
      footer = (
        <div className="space-y-2">
          {joinButton}
          <div className="grid grid-cols-2 gap-2">
            <Button asChild className={cn(secondaryButtonClass, 'h-11')}>
              <Link href={`${PHYSIO}/messages?with=${appointment.patientId}`} onClick={close}>
                <MessageSquare className="mr-2 h-4 w-4" />
                Message
              </Link>
            </Button>
            <Button asChild className={cn(secondaryButtonClass, 'h-11')}>
              <Link href={patientHref} onClick={close}>
                Open patient
              </Link>
            </Button>
          </div>
        </div>
      )
    } else if (appointment.status === 'no_show') {
      footer = (
        <div className="space-y-2">
          {closedMissed && (
            <Button className={cn(primaryButtonClass, 'h-11 w-full')} disabled={busy !== null} onClick={() => setView('propose')}>
              <CalendarDays className="mr-2 h-4 w-4" />
              Rebook free (no new payment)
            </Button>
          )}
          <Button
            className={cn(secondaryButtonClass, 'h-11 w-full')}
            disabled={busy !== null}
            onClick={() => void setStatus('done', 'completed', 'Changed to done.', 'success', () => setView('note'))}
          >
            They came after all: mark done
          </Button>
          {/* Their own patient (no clinic, not a paid Rehabify visit): their missed-visit fee */}
          {!closedMissed && !(appointment as { clinicId?: string }).clinicId && (
            <Button
              className={cn(secondaryButtonClass, 'h-11 w-full')}
              disabled={busy !== null}
              onClick={() =>
                setFeeFor({ appointmentId: appointment._id, kind: 'no_show', patientName: patientName(appointment), start: appointment.startTime })
              }
            >
              Charge a missed-visit fee
            </Button>
          )}
          <ChargeFeeDrawer target={feeFor} onClose={() => setFeeFor(null)} />
        </div>
      )
    } else {
      footer = (
        <div className="grid grid-cols-2 gap-2">
          <Button asChild className={cn(secondaryButtonClass, 'h-11')}>
            <Link href={`${PHYSIO}/messages?with=${appointment.patientId}`} onClick={close}>
              <MessageSquare className="mr-2 h-4 w-4" />
              Message
            </Link>
          </Button>
          <Button asChild className={cn(primaryButtonClass, 'h-11')}>
            <Link href={patientHref} onClick={close}>
              Open patient
            </Link>
          </Button>
        </div>
      )
    }
  }

  if (view === 'invoice' && needsInvoice) {
    const loading = servicesLoading
    const home = service?.mode === 'home'
    // The physio's payout (plus their travel share once the area is known), never the patient's price
    const earnings = service ? earningsFor(service, home && visit ? zones?.find((zone) => zone.id === visit.zoneId) : null) : null
    const ready = Boolean(service) && (!home || (Boolean(visit) && Boolean(address.trim())))

    title = 'Accept & send invoice'
    description = `${lagosShortDate(appointment.startTime)}, ${lagosTime(appointment.startTime)} · ${name}`
    body = (
      <div className="space-y-4">
        <p className="flex items-start gap-1 text-sm text-pt-muted">
          Choose what this visit is. {first} gets the invoice at Rehabify’s price and pays to confirm.
          <InfoTip>
            Prices are set by Rehabify. {first} has 24 hours to pay (or until the visit, if that’s sooner) and the time is held for them
            until then. You earn the amount shown once the session is done.
          </InfoTip>
        </p>
        <div className="rounded-2xl bg-pt-sunken p-3.5 text-sm">
          <p className="text-xs font-medium text-pt-muted">{first} asked for</p>
          <p className="mt-0.5 font-semibold text-pt-ink">
            {appointment.serviceType || 'A session'} · {video ? 'Video call' : 'Home visit'}
          </p>
          {appointment.notesForTherapist && <p className="mt-1 whitespace-pre-line text-pt-muted">“{appointment.notesForTherapist}”</p>}
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-pt-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading prices…
          </div>
        ) : services.length === 0 ? (
          <EmptyState
            title="No Rehabify services switched on"
            description="Turn on video sessions or home visits in Settings → Services & coverage."
            action={
              <Button asChild className={cn(secondaryButtonClass, 'h-10')}>
                <Link href={`${PHYSIO}/settings/marketplace`} onClick={close}>
                  Open Services &amp; coverage
                </Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            {services.map((option) => (
              <Choice
                key={option.id}
                icon={<IconChip icon={option.mode === 'home' ? Home : Video} tone={option.mode === 'home' ? 'sun' : 'violet'} />}
                title={option.name}
                detail={`${option.durationLabel} · ${option.mode === 'home' ? 'Home visit' : 'Video call'}`}
                aside={
                  <>
                    <span className="block text-sm font-semibold tabular-nums text-pt-ink">You earn {formatKobo(option.payoutKobo)}</span>
                    {option.travelApplies && <span className="block text-[11px] text-pt-muted">+ your share of travel</span>}
                  </>
                }
                selected={service?.id === option.id}
                onClick={() => setService(option)}
              />
            ))}
          </div>
        )}

        {home && (
          <HomeVisitFields
            idPrefix="invoice"
            zones={zones}
            coveredZones={coveredZones}
            visit={visit}
            onVisit={setVisit}
            address={address}
            onAddress={setAddress}
          />
        )}

        {service && (
          <div className="rounded-2xl bg-pt-green-bg p-4 text-pt-green-fg">
            <p className="text-sm font-semibold">
              You earn {earnings !== null ? formatKobo(earnings) : `${formatKobo(service.payoutKobo)} plus your share of travel`}
            </p>
            <p className="mt-0.5 text-xs opacity-80">
              {service.durationMinutes !== minutes &&
                `Booked for ${service.durationMinutes} min: ${lagosTimeRange(appointment.startTime, appointment.startTime + service.durationMinutes * 60_000)}. `}
              {first} pays Rehabify to confirm, and you’re paid once it’s done.
            </p>
          </div>
        )}
      </div>
    )
    footer = (
      <div className="flex gap-2">
        <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={busy !== null} onClick={() => setView('details')}>
          Back
        </Button>
        <Button
          className={cn(primaryButtonClass, 'h-11 flex-[2]')}
          disabled={!ready || busy !== null}
          onClick={() =>
            service &&
            void run(
              'invoice',
              () =>
                acceptWithInvoice({
                  appointmentId: appointment._id as Id<'appointments'>,
                  serviceId: service.id,
                  zoneId: home ? (visit?.zoneId as Id<'travelZones'>) : undefined,
                  area: home ? visit?.area : undefined,
                  patientAddress: home ? address.trim() : undefined,
                }),
              `Accepted. ${first} has the invoice to pay.`,
              'booked',
              close
            )
          }
        >
          {busy === 'invoice' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Receipt className="mr-2 h-4 w-4" />}
          {!service ? 'Choose a service' : home && !visit ? 'Choose their area' : 'Send invoice'}
        </Button>
      </div>
    )
  }

  if (view === 'propose') {
    // A visit whose time has passed: a paid one is rebooked straight away; an unpaid one is offered to the patient
    const missed = started && (open || closedMissed)
    title = paidMissed ? 'Rebook the missed visit' : missed ? 'Pick a new time' : 'Suggest another time'
    description = `${missed ? 'Missed' : 'Now'}: ${lagosShortDate(appointment.startTime)}, ${lagosTime(appointment.startTime)} · ${minutes} min`
    body = (
      <div className="space-y-4">
        {paidMissed ? (
          <div className="flex gap-3 rounded-2xl bg-pt-green-bg p-3.5 text-sm text-pt-green-fg">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <span className="block font-semibold">Already paid: no new payment</span>
              Pick the new time and it’s booked straight away. {first} is told in the app and by email, and can change it if it doesn’t suit.
            </span>
          </div>
        ) : missed ? (
          <p className="flex items-start gap-1 text-sm text-pt-muted">
            Pick a new time and {first} accepts it.
            <InfoTip>The visit moves to the new time once {first} accepts. You’ll get a notification when they answer.</InfoTip>
          </p>
        ) : (
          <p className="flex items-start gap-1 text-sm text-pt-muted">
            {first} can accept the new time or keep the original.
            <InfoTip>Nothing changes until they answer. You’ll get a notification either way.</InfoTip>
          </p>
        )}
        {appointment.physiotherapistId && (
          <PatientSlotPicker
            physiotherapistId={appointment.physiotherapistId}
            durationMinutes={minutes}
            excludeAppointmentId={appointment._id}
            stepMinutes={30}
            selected={slot}
            onSelect={setSlot}
          />
        )}
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={`Message for ${first} (optional)`}
          rows={2}
          maxLength={500}
          className={cn(fieldClass, 'resize-none')}
        />
      </div>
    )
    footer = (
      <div className="flex gap-2">
        <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={busy !== null} onClick={() => setView('details')}>
          Back
        </Button>
        <Button
          className={cn(primaryButtonClass, 'h-11 flex-[2]')}
          disabled={!slot || busy !== null}
          onClick={() =>
            slot &&
            void run(
              'propose',
              () =>
                (paidMissed ? rebook : propose)({
                  appointmentId: appointment._id as Id<'appointments'>,
                  startTime: slot.start,
                  endTime: slot.end,
                  note: message.trim() || undefined,
                }),
              paidMissed ? `Rebooked for ${lagosShortDate(slot.start)}, ${lagosTime(slot.start)}. ${first} has been told.` : `New time sent to ${first}.`,
              paidMissed ? 'booked' : 'send',
              paidMissed ? close : () => setView('details')
            )
          }
        >
          {slot
            ? `${paidMissed ? 'Rebook for' : 'Suggest'} ${lagosShortDate(slot.start)}, ${lagosTime(slot.start)}`
            : 'Pick a time'}
        </Button>
      </div>
    )
  }

  if (view === 'decline' || view === 'cancel') {
    const declining = view === 'decline'
    title = declining ? 'Decline this request?' : 'Cancel this visit?'
    description = `${lagosDateTime(appointment.startTime)} with ${name}`
    body = (
      <div className="space-y-3">
        <p className="text-sm text-pt-muted">{first} is told in the app and by email. The time becomes free again.</p>
        {!declining && Boolean((appointment as { paidThroughRehabify?: boolean }).paidThroughRehabify) && (
          <p className="rounded-xl bg-pt-amber-bg px-3 py-2.5 text-sm text-pt-amber-fg">
            {first} paid for this visit through Rehabify. They’ll be offered another physiotherapist at the same time or a full refund, and
            there’s no payout for a visit you cancel.
          </p>
        )}
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={`Reason for ${first} (optional)`}
          rows={3}
          maxLength={500}
          className={cn(fieldClass, 'resize-none')}
        />
      </div>
    )
    footer = (
      <div className="flex gap-2">
        <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={busy !== null} onClick={() => setView('details')}>
          Keep it
        </Button>
        <Button
          className="h-11 flex-[2] rounded-xl bg-pt-rose-bg text-pt-rose-fg shadow-none hover:brightness-95"
          disabled={busy !== null}
          onClick={() =>
            void setStatus(
              'cancel',
              'cancelled_by_therapist',
              declining ? 'Request declined. The patient has been told.' : 'Visit cancelled. The patient has been told.',
              'reject',
              close,
              message.trim() || undefined
            )
          }
        >
          {declining ? 'Yes, decline' : 'Yes, cancel visit'}
        </Button>
      </div>
    )
  }

  if (view === 'note') {
    const planning = !writeUp && !finalised
    title = planning ? 'Plan this visit' : 'Session note'
    description = `${name} · ${lagosShortDate(appointment.startTime)}, ${lagosTime(appointment.startTime)}`
    const empty = sameText(note, BLANK, NOTE_KEYS)
    const nothing = empty && !note.check.trim()
    // The plan, word for word: finalising it says it's what happened
    const asPlanned = !finalised && stillPlan && Boolean(note.did.trim()) && note.did.trim() === savedText.did.trim()
    // Parts the quick note doesn't show: they stay as they are, and the full note changes them
    const hasMore = Boolean(existing && (existing.measures?.length || existing.voiceNote || existing.attachments?.length))
    const field = (key: keyof NoteText, label: string, placeholder: string, rows = 2) => (
      <div key={key}>
        <label htmlFor={`note-${key}`} className="mb-1.5 block text-sm font-medium text-pt-ink">
          {label}
        </label>
        <Textarea
          id={`note-${key}`}
          value={note[key]}
          onChange={(e) => setNote((n) => ({ ...n, [key]: e.target.value }))}
          placeholder={placeholder}
          rows={rows}
          // Longer text from the full editor isn't cut
          maxLength={Math.max(2000, savedText[key].length)}
          disabled={notesLoading}
          className={cn(fieldClass, 'max-h-64 resize-none [field-sizing:content]')}
        />
      </div>
    )

    body = (
      <div className="space-y-4">
        {existing ? (
          <p className="text-sm text-pt-muted">
            This note is on {first}’s record. Earlier wording is kept when you change it.{' '}
            <button
              type="button"
              onClick={() => void goTo(`${patientHref}?tab=notes&note=${existing._id}`)}
              className="font-semibold text-pt-ink underline-offset-2 hover:underline"
            >
              {hasMore ? 'Open the full note for its measures and files' : 'Open the full note'}
            </button>
          </p>
        ) : waitingAdd ? (
          <p className="text-sm text-pt-muted">Your note for this visit is saved on this phone and goes when you’re back online. Changes here replace it.</p>
        ) : planning ? (
          <p className="flex items-start gap-1 text-sm text-pt-muted">
            Only you see this plan. After the visit you change it to what happened and finalise it.
            <InfoTip>A plan isn’t part of {first}’s record until you finalise it. If the visit moves to another time, the plan moves with it.</InfoTip>
          </p>
        ) : stillPlan ? (
          <div className="rounded-2xl bg-pt-blue-bg p-3.5 text-sm text-pt-blue-fg">This is the plan you wrote before the visit. Change it to what happened, then finalise it.</div>
        ) : (
          <p className="flex items-start gap-1 text-sm text-pt-muted">
            Finalise it to put it on {first}’s record.
            <InfoTip>Only you see a draft. Once finalised, you and your clinic can see it, and you can still change it. A draft doesn’t count as the session’s note.</InfoTip>
          </p>
        )}
        {visitNotes.length > 1 && (
          <p className="rounded-2xl bg-pt-amber-bg p-3 text-sm text-pt-amber-fg">
            This visit has {visitNotes.length} of your notes. This is the newest.{' '}
            <Link href={`${patientHref}?tab=notes`} onClick={close} className="font-semibold underline underline-offset-2">
              Delete the extra ones on the Notes tab
            </Link>
          </p>
        )}
        {notesLoading && (
          <p className="flex items-center gap-2 text-sm text-pt-muted">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Checking for a note on this visit…
          </p>
        )}
        {planning && earlierNotes.length > 0 && (
          <section aria-label="Earlier notes">
            <h3 className="mb-2 text-sm font-medium text-pt-ink">Last seen {noteDay(earlierNotes[0].sessionDate)}</h3>
            <EarlierNotes notes={earlierNotes} openFirst />
          </section>
        )}
        {!planning && !finalised && savedText.check.trim() && (
          <div className="rounded-2xl bg-pt-sunken p-3.5">
            <p className="text-xs font-medium text-pt-muted">You wanted to check</p>
            <p className="mt-0.5 whitespace-pre-line break-words text-sm text-pt-ink">{savedText.check}</p>
          </div>
        )}
        {planning ? (
          <>
            {field('did', 'Treatment plan', 'e.g. Progress squats to 3 sets, start balance work', 4)}
            {field('check', 'Remember to check', 'e.g. Night pain, how the home exercises went')}
          </>
        ) : (
          <>
            {field('did', 'What you did', 'e.g. Manual therapy to the knee, progressed squats', 3)}
            {field('how', 'How they are', 'e.g. Pain down to 3/10, walking further')}
            {field('plan', 'Plan for next time', 'e.g. Add balance work, review in a week')}
            {showMore ? (
              <>
                {field('found', 'What you found', 'e.g. Knee flexion 110°, mild swelling')}
                {field('assess', 'Assessment', 'e.g. Improving as expected')}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowMore(true)}
                className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-pt-ink underline-offset-2 hover:underline"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                Add findings and assessment
              </button>
            )}
            {!finalised && !notesLoading && online && (
              <button
                type="button"
                onClick={() => void goTo(`${patientHref}?note=new&appointment=${appointment._id}`)}
                className="flex w-full items-center gap-3 rounded-2xl border border-pt-line p-3 text-left text-sm transition hover:bg-pt-hover"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pt-sunken text-pt-ink">
                  {scribeAccess?.enabled ? <Mic className="h-4 w-4" aria-hidden /> : <NotebookPen className="h-4 w-4" aria-hidden />}
                </span>
                <span>
                  <span className="block font-semibold text-pt-ink">Continue in the full editor</span>
                  <span className="block text-pt-muted">
                    {scribeAccess?.enabled ? 'Add measures and files, or dictate it with Rehabify Scribe.' : 'Add measures, a voice note or files.'}
                  </span>
                </span>
              </button>
            )}
          </>
        )}
      </div>
    )

    const saveAsDraft = () =>
      void run(
        'draft',
        async () => {
          if (!online) throw new Error('ConvexError: You’re offline. Plans and drafts are saved when you’re back online.')
          return await storeDraft()
        },
        nothing ? 'Plan removed' : planning ? 'Plan saved' : 'Draft saved',
        'success',
        () => setView('details')
      )

    const finalise = () => {
      if (finalised && !changed) {
        toast('No changes to save')
        close()
        return
      }
      const text = {
        treatmentAdministered: note.did.trim() || undefined,
        subjectiveAssessment: note.how.trim() || undefined,
        planForNextSession: note.plan.trim() || undefined,
        objectiveAssessment: note.found.trim() || undefined,
      }
      const meta = { patientId: appointment.patientId }
      void run(
        'note',
        () => {
          if (existing) {
            // On top of an edit still waiting on this phone, that edit's type and measures go with it
            const kept = waitingEdit
              ? Object.fromEntries(
                  (['noteType', 'measures'] as const).filter((key) => waitingEdit.args[key] !== undefined).map((key) => [key, waitingEdit.args[key]])
                )
              : {}
            const fields = { noteId: existing._id, ...kept, ...text, diagnosis: note.assess.trim() }
            return updateNote(
              { ...fields, expectedVersion: (waitingEdit?.args.expectedVersion as number | undefined) ?? existing.editedAt ?? 0 },
              { label: `Note edit · ${name}`, meta, liveArgs: fields, replaceId: waitingEdit?.id }
            )
          }
          return addNote(
            {
              patientId: appointment.patientId as Id<'users'>,
              noteType: 'treatment_note',
              ...text,
              diagnosis: note.assess.trim() || undefined,
              appointmentId: appointment._id as Id<'appointments'>,
            },
            { label: `Clinical note · ${name}`, meta, replaceId: waitingAdd?.id }
          )
        },
        finalised ? 'Note updated.' : 'Note finalised.',
        'success',
        // Still to be marked done: back to the visit, where that button is
        !finalised && open ? () => setView('details') : close
      )
    }

    footer = planning ? (
      <div className="flex gap-2">
        <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={busy !== null} onClick={() => void keepBeforeLeaving().then((ok) => ok && setView('details'))}>
          Back
        </Button>
        <Button className={cn(primaryButtonClass, 'h-11 flex-[2]')} disabled={(nothing && !visitDraft) || !changed || notesLoading || busy !== null} onClick={saveAsDraft}>
          {busy === 'draft' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save plan
        </Button>
      </div>
    ) : (
      <div className="flex gap-2">
        {finalised ? (
          <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={busy !== null} onClick={() => void leave()}>
            Close
          </Button>
        ) : (
          <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={!changed || notesLoading || busy !== null} onClick={saveAsDraft}>
            {busy === 'draft' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save draft
          </Button>
        )}
        <Button className={cn(primaryButtonClass, 'h-11 flex-[2]')} disabled={empty || notesLoading || busy !== null} onClick={finalise}>
          {busy === 'note' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {finalised ? 'Save changes' : asPlanned ? 'Went as planned, finalise' : 'Finalise note'}
        </Button>
      </div>
    )
  }

  return (
    <PhysioDrawer
      open={isOpen}
      onOpenChange={(next) => (next ? onOpenChange(true) : void leave())}
      title={title}
      description={description}
      footer={footer}
      className="sm:max-w-lg"
    >
      <div key={view} className="animate-in fade-in slide-in-from-right-2 duration-200">
        {body}
      </div>
    </PhysioDrawer>
  )
}
