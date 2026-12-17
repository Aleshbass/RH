'use client'

/**
 * Book a patient in, from anywhere in the physio portal: one drawer that replaces the old
 * calendar form, scheduling wizard, video-call form and the patient page's booking dialog.
 *
 * Steps: who (unless a patient is given) → what (a Rehabify service the patient pays for, or a
 * session type for your own patients) → when (your open times, or the slot you clicked on the
 * calendar) → details → done. Modelled on the patient portal's booking drawer.
 */

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowRight, CalendarDays, Check, Clock, Home, Loader2, MapPin, MessageSquare, NotebookPen, Search, User, UserPlus, Video } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { lagosDate, lagosShortDate, lagosTime, lagosTimeRange } from '@/convex/helpers/lagosTime'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PatientSlotPicker } from '@/components/patient/PatientAppointmentBookingModal'
import AddPatientDirectForm from '@/components/dashboard/physiotherapist/AddPatientDirectForm'
import { lagosDateTimeToMs, lagosToday } from '@/lib/repeatVisits'
import { RepeatPlanner, useRepeatPlan } from '@/components/appointments/RepeatPlanner'
import { SESSION_TYPES, VISIT_LENGTHS, lengthLabel, type SessionType } from '@/components/booking/booking-shared'
import {
  EmptyState,
  IconChip,
  InfoTip,
  PhysioDrawer,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/physio/ui'
import { formatKobo } from '@/lib/rehabify-services'
import { useMutationUntyped, useQueryUntyped } from '@/lib/convexUntyped'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { Choice, HomeVisitFields, earningsFor, useRehabifyServices, type HomeVisit, type ScheduleService } from './rehabifyServices'
import { readableError, scheduleApi } from './shared'
import { makeFunctionReference } from 'convex/server'
import { useMutation, useQuery } from 'convex/react'

// An independent physio's deposit to hold a visit (Settings › Missed visits & waitlist), as clinics have
const practiceRef = makeFunctionReference<'query', Record<string, never>, { kind: 'clinic' | 'solo' } | null>('practice:getMyPractice')
const policyRef = makeFunctionReference<'query', Record<string, never>, { depositNaira: number | null } | null>('clinicPolicies:getPolicy')
const depositInvoiceRef = makeFunctionReference<
  'mutation',
  {
    patientId: Id<'users'>
    appointmentIds: Id<'appointments'>[]
    items: { description: string; quantity: number; unitPrice: number; totalPrice: number }[]
    dueDate: number
  },
  { success: boolean; invoiceNumber?: string; message: string }
>('billing:createInvoice')

export type BookingPatient = { id: string; name: string }
export type BookingOptions = {
  patient?: BookingPatient
  /** A time already chosen (e.g. clicked on the calendar). */
  slot?: { start: number; end?: number }
  mode?: 'telehealth' | 'in-person'
  /** A date to start from when choosing the time (YYYY-MM-DD, Lagos), e.g. "review in a week" */
  suggestedDate?: string
  /** A line shown above the times, e.g. what the note said about the follow-up */
  hint?: string
  /**
   * Add a visit that already happened (never booked), so its note can be written: opens on
   * "Other time or past visit" at this date (YYYY-MM-DD, Lagos).
   */
  pastDate?: string
}

type Step = 'patient' | 'new' | 'what' | 'when' | 'details' | 'done'
type Slot = { start: number; end: number; duration: number }

type PatientOption = { _id: string; firstName?: string; lastName?: string; email?: string; patientNumber?: string }

const BookingContext = createContext<(options?: BookingOptions) => void>(() => undefined)

// Open times are offered on the clock (9:00, 9:30, 10:00…) whatever the visit's length
const OPEN_TIME_STEP_MINUTES = 30

// The length of your last own-patient booking starts the next one (1 hour until you choose another)
const LENGTH_KEY = 'rh_physio_visit_length'
function readLastLength(): number {
  try {
    const saved = Number(window.localStorage.getItem(LENGTH_KEY))
    return VISIT_LENGTHS.includes(saved) ? saved : 60
  } catch {
    return 60
  }
}
function rememberLength(minutes: number) {
  try {
    window.localStorage.setItem(LENGTH_KEY, String(minutes))
  } catch {
    // Private mode or storage full: next time just starts at 1 hour
  }
}

/** A paid visit that didn't happen and can be rebooked free (rehabifyFollowUps.getRebookableVisits). */
type RebookableVisit = { appointmentId: string; startTime: number; endTime: number; serviceType: string; status: string; video: boolean }

/** Opens the booking drawer: `openBooking({ patient, slot, mode })`, all optional. */
export function useBooking() {
  return useContext(BookingContext)
}

export function BookingProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<BookingOptions | null>(null)
  // A fresh drawer each time, so nothing from the last booking lingers
  const [run, setRun] = useState(0)
  const openBooking = useCallback((next?: BookingOptions) => {
    setOptions(next ?? {})
    setRun((n) => n + 1)
  }, [])
  return (
    <BookingContext.Provider value={openBooking}>
      {children}
      {options && <BookingDrawer key={run} options={options} onClose={() => setOptions(null)} />}
    </BookingContext.Provider>
  )
}

function fullName(p: { firstName?: string; lastName?: string }) {
  return [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Patient'
}

function StepBar({ index, total }: { index: number; total: number }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="flex flex-1 gap-1.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn('h-1.5 flex-1 rounded-full transition-colors', i <= index ? 'bg-pt-ink' : 'bg-pt-line-strong')} />
        ))}
      </div>
      <span className="text-xs font-medium tabular-nums text-pt-muted">
        Step {index + 1} of {total}
      </span>
    </div>
  )
}

function Summary({ patient, title, slot, mode }: { patient: string; title: string; slot: Slot; mode: string }) {
  return (
    <div className="rounded-2xl bg-pt-sunken p-4">
      <p className="text-sm text-pt-muted">
        {title} with <span className="font-semibold text-pt-ink">{patient}</span>
      </p>
      <p className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-pt-ink">
        <CalendarDays className="h-4 w-4 shrink-0 text-pt-faint" aria-hidden />
        {lagosDate(slot.start)}
      </p>
      <p className="mt-0.5 pl-[22px] text-base font-semibold tabular-nums text-pt-ink">
        {lagosTimeRange(slot.start, slot.end)} <span className="text-sm font-normal text-pt-muted">· {mode}</span>
      </p>
    </div>
  )
}

function BookingDrawer({ options, onClose }: { options: BookingOptions; onClose: () => void }) {
  const [open, setOpen] = useState(true)
  const [patient, setPatient] = useState<BookingPatient | null>(options.patient ?? null)
  const [step, setStep] = useState<Step>(options.patient ? 'what' : 'patient')
  const [search, setSearch] = useState('')
  const [sessionType, setSessionType] = useState<SessionType | null>(null)
  const [mode, setMode] = useState<'telehealth' | 'in-person'>(options.mode ?? 'telehealth')
  const [service, setService] = useState<ScheduleService | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [visit, setVisit] = useState<HomeVisit | null>(null)
  const [address, setAddress] = useState('')
  const [location, setLocation] = useState('')
  const [notes, setNotes] = useState('')
  const practice = useQuery(practiceRef, {})
  const policy = useQuery(policyRef, practice?.kind === 'solo' ? {} : 'skip')
  const requestDeposit = useMutation(depositInvoiceRef)
  const [askDeposit, setAskDeposit] = useState(false)
  const depositNaira = practice?.kind === 'solo' ? (policy?.depositNaira ?? null) : null
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    payoutKobo?: number
    holdExpiresAt?: number
    past?: boolean
    booked?: number
    skipped?: number[]
    appointmentId?: string
    /** Booked from sessions the patient already paid for: how many are left */
    prepaid?: { left: number }
  } | null>(null)
  // Your own patients: any date and time, past ones too (a visit agreed by phone and never entered)
  const [manualTime, setManualTime] = useState(Boolean(options.pastDate))
  const [manualDate, setManualDate] = useState(
    () => options.pastDate ?? (options.suggestedDate && options.suggestedDate >= lagosToday() ? options.suggestedDate : lagosToday())
  )
  const [manualClock, setManualClock] = useState('09:00')
  // Your own patients: how long the visit is, chosen by you (Rehabify services set their own)
  const [lengthMin, setLengthMin] = useState<number>(readLastLength)
  // A paid visit that didn't happen, being rebooked free instead of booking a new paid session
  const [rebookOf, setRebookOf] = useState<RebookableVisit | null>(null)

  const me = useQueryUntyped(scheduleApi.users.getMyUser) as { _id: string } | null | undefined
  const patients = useQueryUntyped(scheduleApi.patients.getMyPatientOptions, step === 'patient' ? {} : 'skip') as PatientOption[] | undefined
  const { isRehabify, coverage, zones, services, coveredZones, loading: servicesLoading } = useRehabifyServices(patient?.id)
  // Sessions the patient already paid Rehabify for (recorded by the care team): no payment step
  const prepaidTotal = isRehabify ? services.reduce((sum, option) => sum + option.prepaidLeft, 0) : 0
  const prepaidService = isRehabify && Boolean(service && service.prepaidLeft > 0)
  // What the physio earns (payout plus their travel share once the area is known), never the patient's price
  const earnings =
    isRehabify && service
      ? earningsFor(service, service.mode === 'home' && visit ? zones?.find((zone) => zone.id === visit.zoneId) : null)
      : null

  const createAppointment = useMutationUntyped(scheduleApi.appointments.createAppointment)
  const rebookMissed = useMutationUntyped(scheduleApi.rehabifyFollowUps.rebookMissedVisit)
  const rebookable = useQueryUntyped(
    scheduleApi.rehabifyFollowUps.getRebookableVisits,
    patient && isRehabify ? { patientId: patient.id } : 'skip'
  ) as RebookableVisit[] | undefined
  const scheduleFollowUp = useMutationUntyped(scheduleApi.rehabifyFollowUps.scheduleRehabifyFollowUp)

  const offersOnline = coverage?.offersOnlineSessions ?? true

  // How far back a visit that already happened can be added: a year, or what the patient's clinic
  // allows its clinicians (Team page, appointments.getPastVisitRule)
  const pastRule = useQueryUntyped(
    scheduleApi.appointments.getPastVisitRule,
    patient && !isRehabify && !servicesLoading ? { patientId: patient.id } : 'skip'
  ) as { days: number; clinicName: string | null } | undefined
  const pastDays = pastRule?.days ?? 365
  const earliestDate = lagosToday(Date.now() - pastDays * 24 * 60 * 60 * 1000)

  const duration = rebookOf
    ? Math.max(15, Math.round((rebookOf.endTime - rebookOf.startTime) / 60_000))
    : isRehabify
      ? service?.durationMinutes ?? 60
      : lengthMin
  const sessionTitle = rebookOf ? rebookOf.serviceType : isRehabify ? service?.name ?? 'Session' : sessionType?.title ?? 'Session'
  const modeLabel = rebookOf
    ? rebookOf.video
      ? 'Video call'
      : 'In person'
    : isRehabify
    ? service?.mode === 'home'
      ? 'Home visit'
      : 'Video call'
    : mode === 'telehealth'
      ? 'Video call'
      : 'In person'
  const firstName = patient?.name.split(' ')[0] ?? 'the patient'

  // The calendar slot, sized to the session once we know how long it is
  const fixedSlot = options.slot ? { start: options.slot.start, end: options.slot.start + duration * 60_000, duration } : null

  // A course of visits (your own patients): the planner checks your diary and the care plan
  const repeat = useRepeatPlan({
    firstStart: slot?.start ?? null,
    durationMinutes: duration,
    physiotherapistId: me?._id ?? null,
    patientId: patient?.id ?? null,
    available: !isRehabify && !rebookOf,
  })
  const slotIsPast = Boolean(slot && slot.end <= Date.now())
  // Further back than the patient's clinic lets its clinicians go (the server says the same)
  const pastNotAllowed =
    slotIsPast && slot !== null && Boolean(pastRule?.clinicName) && (pastDays === 0 || slot.start < lagosDateTimeToMs(earliestDate, '00:00'))

  const setManualSlot = (date: string, clock: string) => {
    const start = lagosDateTimeToMs(date, clock)
    setSlot(Number.isNaN(start) ? null : { start, end: start + duration * 60_000, duration })
  }

  // A typed or calendar time keeps its start; a picked open time is chosen again for the new length
  const changeLength = (minutes: number) => {
    setLengthMin(minutes)
    if (!slot) return
    if (manualTime || fixedSlot) setSlot({ start: slot.start, end: slot.start + minutes * 60_000, duration: minutes })
    else setSlot(null)
  }
  const lengthField =
    !isRehabify && !rebookOf ? (
      <div>
        <label htmlFor="booking-length" className="mb-2 block text-sm font-medium text-pt-ink">
          Length
        </label>
        <Select value={String(lengthMin)} onValueChange={(value) => changeLength(Number(value))}>
          <SelectTrigger id="booking-length" className={cn(fieldClass, 'h-11 w-full')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from(new Set([...VISIT_LENGTHS, lengthMin]))
              .sort((a, b) => a - b)
              .map((minutes) => (
                <SelectItem key={minutes} value={String(minutes)}>
                  {lengthLabel(minutes)}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
    ) : null

  const close = () => {
    if (busy) return
    setOpen(false)
    window.setTimeout(onClose, 250)
  }

  const goTo = (next: Step) => setStep(next)
  const afterWhat = () => {
    if (fixedSlot) {
      setSlot(fixedSlot)
      goTo('details')
    } else {
      // A typed time is resized to the session just chosen (Rehabify patients pick from open times)
      if (manualTime && !isRehabify) setManualSlot(manualDate, manualClock)
      goTo('when')
    }
  }

  const book = async () => {
    if (!patient || !slot) return
    if (isRehabify && service?.mode === 'home') {
      if (!visit) return toast.error('Choose the patient’s area')
      if (!address.trim()) return toast.error('Add the address for the home visit')
    }
    setBusy(true)
    try {
      if (isRehabify && service) {
        const res = (await scheduleFollowUp({
          patientId: patient.id as Id<'users'>,
          serviceId: service.id,
          slotStart: slot.start,
          zoneId: service.mode === 'home' ? (visit?.zoneId as Id<'travelZones'>) : undefined,
          area: service.mode === 'home' ? visit?.area : undefined,
          patientAddress: service.mode === 'home' ? address.trim() : undefined,
          notes: notes.trim() || undefined,
        })) as { payoutKobo: number; holdExpiresAt: number; prepaid?: { left: number } }
        setResult(res)
      } else {
        const res = (await createAppointment({
          patientId: patient.id as Id<'users'>,
          startTime: slot.start,
          endTime: slot.end,
          serviceType: sessionTitle,
          appointmentType: mode,
          location: mode === 'in-person' ? location.trim() || undefined : undefined,
          notesForTherapist: notes.trim() || undefined,
          repeatStartTimes: repeat.bookStarts.length > 0 ? repeat.bookStarts : undefined,
        })) as { past?: boolean; booked?: number; skipped?: number[]; appointmentId?: string }
        setResult({ past: res?.past, booked: res?.booked, skipped: res?.skipped, appointmentId: res?.appointmentId })
        rememberLength(lengthMin)
        // The deposit to hold it: a payment request to the patient, linked to the visit
        if (askDeposit && depositNaira && !res?.past && res?.appointmentId) {
          try {
            const label = `Deposit for your visit on ${new Date(slot.start).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })}`
            await requestDeposit({
              patientId: patient.id as Id<'users'>,
              appointmentIds: [res.appointmentId as Id<'appointments'>],
              items: [{ description: label, quantity: 1, unitPrice: depositNaira, totalPrice: depositNaira }],
              dueDate: slot.start,
            })
            toast.success('Deposit request made', { description: 'Send the pay link from Billing › Invoices.' })
          } catch (error) {
            toast.error(readableError(error, 'The visit is booked, but the deposit request couldn’t be made.'))
          }
          setAskDeposit(false)
        }
      }
      playSound('booked')
      goTo('done')
    } catch (error) {
      playSound('error')
      toast.error(readableError(error, 'Couldn’t book that time. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const sendRebook = async () => {
    if (!rebookOf || !slot) return
    setBusy(true)
    try {
      await rebookMissed({
        appointmentId: rebookOf.appointmentId as Id<'appointments'>,
        startTime: slot.start,
        endTime: slot.end,
        note: notes.trim() || undefined,
      })
      setResult({})
      playSound('send')
      goTo('done')
    } catch (error) {
      playSound('error')
      toast.error(readableError(error, 'Couldn’t send that time. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  // ── Steps ──────────────────────────────────────────────────────────────────

  const steps: Step[] = [...(options.patient ? [] : (['patient'] as Step[])), 'what', ...(options.slot ? [] : (['when'] as Step[])), 'details']
  const stepIndex = steps.indexOf(step)

  const titles: Record<Step, { title: string; description?: ReactNode }> = {
    patient: { title: 'New appointment', description: 'Who is it for?' },
    new: { title: 'New patient', description: 'Add them, then book them in' },
    what: { title: patient ? `Book ${firstName}` : 'New appointment', description: isRehabify ? 'Which Rehabify service is this?' : 'What kind of session is this?' },
    when: rebookOf
      ? { title: 'Rebook the missed visit', description: `${sessionTitle} · ${duration} min · already paid` }
      : { title: 'Choose a time', description: `${sessionTitle} · ${lengthLabel(duration)}` },
    details: { title: 'Check and book', description: 'Make sure everything looks right' },
    done: { title: rebookOf ? 'Rebooked' : isRehabify && !result?.prepaid ? 'Sent to pay' : result?.past && (result.booked ?? 1) === 1 ? 'Saved' : 'Booked in' },
  }

  let body: ReactNode = null
  let footer: ReactNode = null

  if (step === 'patient') {
    const q = search.trim().toLowerCase()
    const list = (patients ?? []).filter((p) => !q || `${fullName(p)} ${p.email ?? ''} ${p.patientNumber ?? ''}`.toLowerCase().includes(q))
    body = (
      <div>
        <StepBar index={stepIndex} total={steps.length} />
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pt-faint" />
          <Input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search your patients"
            aria-label="Search your patients"
            className={cn(fieldClass, 'h-11 pl-9')}
          />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1 text-xs text-pt-muted">
            Only patients in your care are listed
            <InfoTip>Someone new? Tap New patient: add their name (email is optional) and book them straight away.</InfoTip>
          </p>
          <button
            type="button"
            onClick={() => goTo('new')}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold text-pt-ink transition-colors hover:bg-pt-hover"
          >
            <UserPlus className="h-4 w-4" /> New patient
          </button>
        </div>
        <div className="mt-3 space-y-1">
          {patients === undefined ? (
            <div className="flex items-center gap-2 py-8 text-sm text-pt-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading your patients…
            </div>
          ) : list.length === 0 ? (
            <EmptyState
              icon={<User />}
              title={q ? 'No patient matches' : 'No patients yet'}
              description={q ? 'Try another name, email or Rehabify ID, or add them as a new patient.' : 'Patients you treat show up here.'}
              action={
                <Button className={cn(primaryButtonClass, 'h-10')} onClick={() => goTo('new')}>
                  <UserPlus className="mr-2 h-4 w-4" />
                  New patient
                </Button>
              }
            />
          ) : (
            list.slice(0, 60).map((p) => (
              <button
                key={p._id}
                type="button"
                onClick={() => {
                  setPatient({ id: p._id, name: fullName(p) })
                  goTo('what')
                }}
                className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-pt-hover"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pt-sunken text-xs font-semibold text-pt-ink">
                  {fullName(p)
                    .split(' ')
                    .map((part) => part[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-pt-ink">{fullName(p)}</span>
                  <span className="block truncate text-xs text-pt-muted">{p.patientNumber ?? p.email ?? ''}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-pt-faint" />
              </button>
            ))
          )}
        </div>
      </div>
    )
  }

  if (step === 'new') {
    body = (
      <AddPatientDirectForm
        onAdded={(added) => {
          setPatient({ id: added.patientId, name: added.name })
          setService(null)
          setSessionType(null)
          goTo('what')
        }}
        onCancel={() => goTo('patient')}
      />
    )
  }

  if (step === 'what') {
    const loading = servicesLoading
    body = (
      <div>
        <StepBar index={stepIndex} total={steps.length} />
        {loading ? (
          <div className="flex items-center gap-2 py-10 text-sm text-pt-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : isRehabify ? (
          <div className="space-y-3">
            {(rebookable ?? []).map((missed) => (
              <div key={missed.appointmentId} className="rounded-2xl border border-pt-line bg-pt-sunken p-4">
                <p className="text-sm font-semibold text-pt-ink">Missed visit, already paid</p>
                <p className="mt-1 text-sm text-pt-muted">
                  {missed.serviceType} on {lagosShortDate(missed.startTime)}, {lagosTime(missed.startTime)} didn’t happen. Rebook it and{' '}
                  {firstName} won’t pay again.
                </p>
                <Button
                  className={cn(primaryButtonClass, 'mt-3 h-10')}
                  onClick={() => {
                    setRebookOf(missed)
                    setSlot(null)
                    goTo('when')
                  }}
                >
                  <CalendarDays className="mr-2 h-4 w-4" />
                  Rebook this visit free
                </Button>
              </div>
            ))}
            {prepaidTotal > 0 && (
              <div className="rounded-2xl bg-pt-green-bg p-3.5 text-sm text-pt-green-fg">
                <p className="font-semibold">
                  {firstName} has {prepaidTotal} prepaid session{prepaidTotal === 1 ? '' : 's'} to book
                </p>
                <p className="mt-0.5 opacity-90">They’ve already paid Rehabify. Booking one confirms it straight away, with nothing for them to pay.</p>
              </div>
            )}
            <div className="flex gap-2 rounded-2xl bg-pt-blue-bg p-3.5 text-sm text-pt-blue-fg">
              <span>
                {patient?.name} came through Rehabify, so each session is paid at the Rehabify price.
              </span>
              <InfoTip label="How paid sessions work">
                They get a link to pay and have 24 hours to do it. The time is held for them until then. You earn the amount shown once the session is done.
              </InfoTip>
            </div>
            {services.length === 0 ? (
              <EmptyState
                title="No Rehabify services switched on"
                description="Turn on video sessions or home visits in Settings → Services & coverage."
                action={
                  <Button asChild className={cn(secondaryButtonClass, 'h-10')}>
                    <Link href="/dashboard/physiotherapist/settings/marketplace" onClick={close}>
                      Open Services &amp; coverage
                    </Link>
                  </Button>
                }
              />
            ) : (
              services.map((option) => (
                <Choice
                  key={option.id}
                  icon={<IconChip icon={option.mode === 'home' ? Home : Video} tone={option.mode === 'home' ? 'sun' : 'violet'} />}
                  title={option.name}
                  detail={`${option.durationLabel} · ${option.mode === 'home' ? 'Home visit' : 'Video call'}${
                    option.prepaidLeft > 0 ? ` · Prepaid: ${option.prepaidLeft} left` : ''
                  }`}
                  aside={
                    <>
                      <span className="block text-sm font-semibold tabular-nums text-pt-ink">You earn {formatKobo(option.payoutKobo)}</span>
                      {option.travelApplies && <span className="block text-[11px] text-pt-muted">+ your share of travel</span>}
                    </>
                  }
                  selected={service?.id === option.id}
                  onClick={() => setService(option)}
                />
              ))
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2">
              {SESSION_TYPES.map((type) => (
                <Choice
                  key={type.id}
                  icon={<IconChip icon={Clock} tone="neutral" />}
                  title={type.title}
                  detail={type.description}
                  selected={sessionType?.id === type.id}
                  onClick={() => setSessionType(type)}
                />
              ))}
            </div>
            <div>
              <p className="mb-2 flex items-center gap-1 text-sm font-medium text-pt-ink">
                How you’ll meet
                <InfoTip>Video sessions get a private link automatically. Join shows on Today, your Schedule and the patient’s page, and opens 15 minutes before.</InfoTip>
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(['telehealth', 'in-person'] as const)
                  .filter((m) => m === 'in-person' || offersOnline)
                  .map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      className={cn(
                        'flex items-center justify-center gap-2 rounded-2xl border px-3 py-3.5 text-sm font-semibold transition-colors',
                        mode === m ? 'border-pt-ink bg-pt-primary text-pt-on-primary' : 'border-pt-line-strong bg-pt-surface text-pt-ink hover:bg-pt-hover'
                      )}
                    >
                      {m === 'telehealth' ? <Video className="h-4 w-4" /> : <MapPin className="h-4 w-4" />}
                      {m === 'telehealth' ? 'Video call' : 'In person'}
                    </button>
                  ))}
              </div>
            </div>
            {lengthField}
          </div>
        )}
      </div>
    )
    const ready = isRehabify ? Boolean(service) : Boolean(sessionType)
    footer = (
      <div className="flex gap-2">
        {!options.patient && (
          <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} onClick={() => goTo('patient')}>
            Back
          </Button>
        )}
        <Button className={cn(primaryButtonClass, 'h-11 flex-[2]')} disabled={!ready} onClick={afterWhat}>
          {ready ? 'Continue' : isRehabify ? 'Choose a service' : 'Choose a session type'}
        </Button>
      </div>
    )
  }

  if (step === 'when' && !me) {
    body = (
      <div className="flex items-center gap-2 py-10 text-sm text-pt-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your diary…
      </div>
    )
  }

  if (step === 'when' && me) {
    body = (
      <div>
        <StepBar index={stepIndex} total={steps.length} />
        {options.hint && (
          <p className="mb-4 rounded-2xl bg-pt-blue-bg px-3 py-2.5 text-sm text-pt-blue-fg">
            {options.hint}
            {options.suggestedDate && <> Around {lagosDate(Date.parse(`${options.suggestedDate}T12:00:00+01:00`))}.</>}
          </p>
        )}
        {lengthField && <div className="mb-4">{lengthField}</div>}
        {!rebookOf && !isRehabify && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-pt-sunken p-1" role="tablist" aria-label="How to choose the time">
            {[
              { manual: false, label: 'My open times' },
              { manual: true, label: 'Other time or past visit' },
            ].map((choice) => (
              <button
                key={choice.label}
                type="button"
                role="tab"
                aria-selected={manualTime === choice.manual}
                onClick={() => {
                  if (manualTime === choice.manual) return
                  setManualTime(choice.manual)
                  if (choice.manual) setManualSlot(manualDate, manualClock)
                  else setSlot(null)
                }}
                className={cn(
                  'h-10 rounded-xl px-2 text-sm font-medium transition',
                  manualTime === choice.manual ? 'bg-pt-surface text-pt-ink shadow-sm' : 'text-pt-muted hover:text-pt-ink'
                )}
              >
                {choice.label}
              </button>
            ))}
          </div>
        )}
        {options.pastDate && isRehabify && (
          <p className="mb-4 rounded-2xl bg-pt-amber-bg p-3 text-sm text-pt-amber-fg">
            {firstName} is a Rehabify patient, so each session is booked and paid for first. A visit that already happened can’t be added
            here. Write the note on today’s visit, or ask Rehabify’s care team.
          </p>
        )}
        {manualTime && !rebookOf && !isRehabify ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="booking-date" className="mb-1.5 block text-sm font-medium text-pt-ink">
                  Date
                </label>
                <Input
                  id="booking-date"
                  type="date"
                  min={pastDays > 0 ? earliestDate : lagosToday()}
                  value={manualDate}
                  onChange={(e) => {
                    setManualDate(e.target.value)
                    setManualSlot(e.target.value, manualClock)
                  }}
                  className={cn(fieldClass, 'h-11')}
                />
              </div>
              <div>
                <label htmlFor="booking-time" className="mb-1.5 block text-sm font-medium text-pt-ink">
                  Time
                </label>
                <Input
                  id="booking-time"
                  type="time"
                  step={300}
                  value={manualClock}
                  onChange={(e) => {
                    setManualClock(e.target.value)
                    setManualSlot(manualDate, e.target.value)
                  }}
                  className={cn(fieldClass, 'h-11')}
                />
              </div>
            </div>
            {pastNotAllowed ? (
              <p className="rounded-2xl bg-pt-amber-bg p-3 text-sm text-pt-amber-fg">
                {pastDays === 0
                  ? `${pastRule?.clinicName ?? 'Your clinic'} doesn’t let clinicians add visits that already happened. Ask the clinic owner to add it.`
                  : `${pastRule?.clinicName ?? 'Your clinic'} lets clinicians add visits up to ${pastDays} days back. Ask the clinic owner to add older ones.`}
              </p>
            ) : (
              slotIsPast && (
                <p className="rounded-2xl bg-pt-green-bg p-3 text-sm text-pt-green-fg">
                  This time has passed, so it’s saved as a visit {firstName} attended. Nothing is sent to them, and you can write the note
                  straight after.
                </p>
              )
            )}
          </div>
        ) : (
          <PatientSlotPicker
            physiotherapistId={me._id}
            durationMinutes={duration}
            stepMinutes={OPEN_TIME_STEP_MINUTES}
            selected={slot}
            onSelect={setSlot}
          />
        )}
        <p className="mt-4 flex items-center gap-1 text-xs text-pt-muted">
          {manualTime ? 'Any date and time, in Lagos time' : 'Times come from your working hours'}
          <InfoTip>
            Open times are every 30 minutes and follow your working hours, days off and existing bookings, in Lagos time. To book outside them, or to add a visit that already happened, enter the date and time yourself.
          </InfoTip>
        </p>
      </div>
    )
    footer = (
      <div className="space-y-3">
        {slot && (
          <p className="text-sm text-pt-muted">
            <span className="font-semibold text-pt-ink">
              {lagosShortDate(slot.start)}, {lagosTime(slot.start)}
            </span>{' '}
            · {lengthLabel(duration)}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            className={cn(secondaryButtonClass, 'h-11 flex-1')}
            disabled={busy}
            onClick={() => {
              setRebookOf(null)
              goTo('what')
            }}
          >
            Back
          </Button>
          {rebookOf ? (
            <Button className={cn(primaryButtonClass, 'h-11 flex-[2]')} disabled={!slot || busy} onClick={() => void sendRebook()}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {slot ? `Rebook for ${lagosShortDate(slot.start)}, ${lagosTime(slot.start)}` : 'Pick the new time'}
            </Button>
          ) : (
            <Button className={cn(primaryButtonClass, 'h-11 flex-[2]')} disabled={!slot || pastNotAllowed} onClick={() => goTo('details')}>
              {slot ? 'Continue' : 'Pick a time to continue'}
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (step === 'details' && slot && patient) {
    const home = isRehabify && service?.mode === 'home'
    body = (
      <div className="space-y-5">
        <StepBar index={stepIndex} total={steps.length} />
        <Summary patient={patient.name} title={sessionTitle} slot={slot} mode={modeLabel} />

        {home && (
          <HomeVisitFields
            idPrefix="booking"
            zones={zones}
            coveredZones={coveredZones}
            visit={visit}
            onVisit={setVisit}
            address={address}
            onAddress={setAddress}
          />
        )}

        <RepeatPlanner repeat={repeat} />

        {!isRehabify && mode === 'in-person' && (
          <div>
            <label htmlFor="booking-location" className="mb-1.5 block text-sm font-medium text-pt-ink">
              Where <span className="font-normal text-pt-faint">(optional)</span>
            </label>
            <Input
              id="booking-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Clinic or the patient’s address"
              maxLength={300}
              className={cn(fieldClass, 'h-11')}
            />
          </div>
        )}

        {isRehabify && service && (
          <div className="rounded-2xl bg-pt-green-bg p-4 text-pt-green-fg">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              You earn {earnings !== null ? formatKobo(earnings) : `${formatKobo(service.payoutKobo)} plus your share of travel`}
              <InfoTip>
                {prepaidService ? `${firstName} has already paid for this session.` : `${firstName} pays Rehabify’s standard price to confirm.`} You’re paid your
                payout{service.travelApplies ? ' and your share of travel' : ''} once the session is done.
              </InfoTip>
            </p>
            <p className="mt-1 text-xs opacity-80">
              {prepaidService
                ? `Prepaid: it’s confirmed as soon as you book. ${firstName} has ${service.prepaidLeft} left.`
                : `${firstName} has 24 hours to pay. If they don’t, the time is released.`}
            </p>
          </div>
        )}

        <div>
          <label htmlFor="booking-notes" className="mb-1.5 flex items-center gap-1 text-sm font-medium text-pt-ink">
            {isRehabify ? 'Note for the patient' : 'Note for yourself'} <span className="font-normal text-pt-faint">(optional)</span>
          </label>
          <Textarea
            id="booking-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={isRehabify ? 'e.g. Wear comfortable clothes' : 'Anything to remember for this session'}
            rows={3}
            maxLength={1000}
            className={cn(fieldClass, 'resize-none')}
          />
        </div>
        {!isRehabify && depositNaira && slot.start > Date.now() ? (
          <label className="flex items-start gap-2 rounded-2xl bg-pt-sunken p-3 text-sm text-pt-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-pt-ink" checked={askDeposit} onChange={(e) => setAskDeposit(e.target.checked)} />
            <span>
              Ask for a ₦{depositNaira.toLocaleString('en-NG')} deposit to hold it
              <span className="block text-xs text-pt-muted">They get a payment request for the deposit.</span>
            </span>
          </label>
        ) : null}
      </div>
    )
    footer = (
      <div className="flex gap-2">
        <Button className={cn(secondaryButtonClass, 'h-11 flex-1')} disabled={busy} onClick={() => goTo(options.slot ? 'what' : 'when')}>
          Back
        </Button>
        <Button className={cn(primaryButtonClass, 'h-11 flex-[2]')} disabled={busy} onClick={() => void book()}>
          {busy ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Booking…
            </>
          ) : isRehabify && !prepaidService ? (
            `Send to ${firstName} to pay`
          ) : repeat.total > 1 ? (
            `Book ${repeat.total} sessions`
          ) : slotIsPast ? (
            'Save past visit'
          ) : (
            `Book ${firstName} in`
          )}
        </Button>
      </div>
    )
  }

  if (step === 'done' && slot && patient) {
    body = (
      <div className="py-4 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-pt-green-bg text-pt-green-fg">
          <Check className="h-7 w-7" />
        </span>
        <h3 className="mt-4 text-xl font-semibold tracking-tight text-pt-ink">
          {rebookOf
            ? `${firstName}’s visit is rebooked`
            : isRehabify && result?.prepaid
              ? `${firstName} is booked in`
            : isRehabify
              ? `Sent to ${firstName} to pay`
              : (result?.booked ?? 1) > 1
                ? `${result?.booked} visits booked for ${firstName}`
                : result?.past
                  ? 'Saved as an attended visit'
                  : `${firstName} is booked in`}
        </h3>
        <p className="mx-auto mt-2 max-w-sm text-sm text-pt-muted">
          {rebookOf
            ? `${firstName} has been told in the app and by email. It’s already paid, so they don’t pay again, and you’re paid once it’s done.`
            : isRehabify && result?.prepaid
            ? `It’s confirmed, with nothing to pay: it came from their prepaid sessions (${result.prepaid.left} left)${
                result.payoutKobo !== undefined ? `. You earn ${formatKobo(result.payoutKobo)} once it’s done` : ''
              }.`
            : isRehabify && result?.holdExpiresAt
            ? `They pay to confirm${result.payoutKobo !== undefined ? `, and you earn ${formatKobo(result.payoutKobo)}` : ''}. We hold the time until ${lagosShortDate(result.holdExpiresAt)}, ${lagosTime(result.holdExpiresAt)}.`
            : result?.past && (result.booked ?? 1) === 1
              ? 'It’s on your Schedule as attended. Nothing was sent to the patient. Write the note now, while it’s fresh.'
              : `${firstName} gets a notification to confirm. You’ll see ${(result?.booked ?? 1) > 1 ? 'them' : 'it'} on your Schedule.`}
        </p>
        {(result?.skipped?.length ?? 0) > 0 && (
          <p className="mx-auto mt-2 max-w-sm rounded-2xl bg-pt-amber-bg p-3 text-sm text-pt-amber-fg">
            Not booked, because you already have a visit then: {result!.skipped!.map((t) => `${lagosShortDate(t)} ${lagosTime(t)}`).join(', ')}.
          </p>
        )}
        <div className="mt-5 text-left">
          <Summary patient={patient.name} title={sessionTitle} slot={slot} mode={modeLabel} />
        </div>
      </div>
    )
    const writeNoteFor = result?.past && result.appointmentId ? result.appointmentId : null
    footer = writeNoteFor ? (
      <div className="grid grid-cols-2 gap-2">
        <Button className={cn(secondaryButtonClass, 'h-11')} onClick={close}>
          Done
        </Button>
        <Button asChild className={cn(primaryButtonClass, 'h-11')}>
          <Link href={`/dashboard/physiotherapist/patients/${patient.id}?note=new&appointment=${writeNoteFor}`} onClick={close}>
            <NotebookPen className="mr-2 h-4 w-4" />
            Write the note
          </Link>
        </Button>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2">
        <Button asChild className={cn(secondaryButtonClass, 'h-11')}>
          <Link href={`/dashboard/physiotherapist/messages?with=${patient.id}`} onClick={close}>
            <MessageSquare className="mr-2 h-4 w-4" />
            Message
          </Link>
        </Button>
        <Button className={cn(primaryButtonClass, 'h-11')} onClick={close}>
          Done
        </Button>
      </div>
    )
  }

  return (
    <PhysioDrawer open={open} onOpenChange={(next) => !next && close()} title={titles[step].title} description={titles[step].description} footer={footer}>
      <div key={step} className="animate-in fade-in slide-in-from-right-2 duration-200">
        {body}
      </div>
    </PhysioDrawer>
  )
}
