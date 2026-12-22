'use client'

/**
 * Care cases: the Rehabify Care clinician console (build prompt P9) for physios an admin made Care
 * clinicians. The queue (urgent first, then by response deadline), and each case's handover: what
 * the member already answered, why the rules sent them here, their plan and check-ins, the timeline
 * and notes. Accept, contact, schedule, close, or release to a self-guided plan.
 */
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Dumbbell,
  FileText,
  Loader2,
  MessageCircle,
  Phone,
  Stethoscope,
  WhatsApp,
  X,
} from '@/components/icons'
import { EmptyState, PageHeader, Panel, StatusBadge, primaryButtonClass, softButtonClass } from '@/components/physio/ui'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'

type View = 'open' | 'mine' | 'closed'
type Row = {
  caseRef: string
  priority: 'urgent' | 'high' | 'normal' | 'low'
  status: string
  trigger: string
  mode: string
  reasonCodes: string[]
  orgName: string
  slaDueAt: number | null
  createdAt: number
  updatedAt: number
  mine: boolean
  assignee: string | null
  channel: string | null
  bestTime: string | null
  fromPlan: boolean
  isDemo: boolean
}
type Detail = {
  caseRef: string
  status: string
  priority: Row['priority']
  trigger: string
  mode: string
  isDemo: boolean
  slaDueAt: number | null
  createdAt: number
  acceptedAt: number | null
  contactedAt: number | null
  scheduledFor: number | null
  disposition: string | null
  resolutionNote: string | null
  mine: boolean
  assignee: string | null
  org: { name: string; emergencyNumber: string | null; memberWhatsapp: string | null } | null
  member: { name: string | null; rhId: string | null; enroleeRef: string | null; age: number | null; phone: string | null; locale: string }
  contactPreference: { channel: string; bestTime?: string } | null
  handover: { subjective: string[]; objective: string[]; assessment: string[]; plan: string[] } | null
  reasonCodes: string[]
  ruleIds: string[]
  followUp: unknown
  pathway: { title: string; version: string; status: string } | null
  answers: { nodeId: string; question: string; answer: string }[]
  timeline: { at: number; label: string; detail: string }[]
  plan: {
    status: string
    weeks: number
    startedAt: number
    baselinePain: number | null
    latestPain: number | null
    painLog: { day: string; pain: number }[]
    checkIns: { day: number; status: string; pain: number | null; level: string | null }[]
    whatsapp: boolean
  } | null
  notes: { author: string; by: string | null; text: string; at: number }[]
  canRelease: boolean
  soapNote: { subjective: string; objective: string; assessment: string; plan: string; at: number } | null
  canRefer: boolean
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const refs = {
  am: makeFunctionReference<'query', Record<string, never>, boolean>('careClinician:amCareClinician'),
  queue: makeFunctionReference<'query', { view: View }, Row[]>('careClinician:queue'),
  open: makeFunctionReference<'mutation', { caseRef: string }, Detail>('careClinician:openCase'),
  accept: makeFunctionReference<'mutation', { caseRef: string }, { ok: boolean }>('careClinician:accept'),
  contacted: makeFunctionReference<'mutation', { caseRef: string; note?: string }, { ok: boolean }>('careClinician:markContacted'),
  schedule: makeFunctionReference<'mutation', { caseRef: string; at: number; note?: string }, { ok: boolean }>('careClinician:schedule'),
  note: makeFunctionReference<'mutation', { caseRef: string; note: string }, { ok: boolean }>('careClinician:addNote'),
  resolve: makeFunctionReference<'mutation', { caseRef: string; disposition: string; note?: string }, { ok: boolean }>('careClinician:resolve'),
  release: makeFunctionReference<'mutation', { caseRef: string; note: string }, { ok: boolean }>('careClinician:releaseToPlan'),
  saveSoap: makeFunctionReference<'mutation', { caseRef: string; subjective: string; objective: string; assessment: string; plan: string }, { ok: boolean }>('careClinician:saveSoapNote'),
  refer: makeFunctionReference<'mutation', { caseRef: string; mode: 'video' | 'in_person' | 'home'; note: string }, { ok: boolean }>('careClinician:referForVisit'),
}

/** When the Care cases console went live (the "New" tag shows for 72 hours) */
const CARE_CASES_SINCE = '2026-12-18T15:00:00Z'
const SOAP_REFER_SINCE = '2026-12-22T06:00:00Z'

const PRIORITY: Record<Row['priority'], { label: string; tone: 'red' | 'amber' | 'blue' | 'neutral' }> = {
  urgent: { label: 'Urgent', tone: 'red' },
  high: { label: 'High', tone: 'amber' },
  normal: { label: 'Normal', tone: 'blue' },
  low: { label: 'Low', tone: 'neutral' },
}
const STATUS: Record<string, string> = { open: 'New', accepted: 'Accepted', contacted: 'Contacted', scheduled: 'Scheduled', resolved: 'Closed', cancelled: 'Cancelled' }
const CHANNEL: Record<string, string> = { whatsapp_call: 'WhatsApp call', video: 'Video call', in_person: 'Clinic visit', home: 'Home visit' }
const REASONS: Record<string, string> = {
  LEG_PAIN_BELOW_KNEE: 'Leg pain below the knee',
  OUTSIDE_PATHWAY: 'Pain outside the low back',
  NEURO_SYMPTOMS: 'Nerve symptoms in the leg',
  FUNCTION_LIMITED: "Can't do most usual activities",
  MOVEMENT_LIMITED: "Couldn't do the movement check",
  PERSISTENT_PAIN: 'Pain for more than 12 weeks',
  HIGH_PAIN: 'Pain 8 or more out of 10',
  RED_FLAG: 'Red flag',
  MEMBER_REQUEST: 'Asked for a person',
  MEMBER_URGENT_HELP: 'Pressed "I need urgent help"',
  PAIN_WORSE: 'Pain worse at a check-in',
  NEW_RED_FLAG: 'New red flag at a check-in',
  MISSED_CHECK_INS: 'Missed two check-ins',
  UNDER_18: 'Under 18',
  COVER_NOT_ACTIVE: 'HMO cover not active',
  SAFE_MODE: 'Safe mode on',
  SELF_MANAGEABLE: 'Answers fit a self-guided plan',
  MEMBER_REQUESTED_HUMAN: 'Asked for a person',
  AGE_OUT_OF_RANGE: 'Age outside the pathway',
  NO_CARE_PLAN: 'No self-guided plan fits',
  NO_RULE_MATCHED: 'No rule matched: a person should look',
  INVALID_ANSWER: 'An answer couldn’t be read',
  MISSING_REQUIRED: 'A required answer is missing',
  PATHWAY_INVALID: 'Pathway problem: a person should look',
  ENGINE_ERROR: 'Check problem: a person should look',
  RULE_ERROR: 'Rule problem: a person should look',
  DEAD_END: 'Check couldn’t continue',
  LOOP_LIMIT: 'Check couldn’t continue',
  UNKNOWN_NODE: 'Check couldn’t continue',
  UNKNOWN_DECISION_POINT: 'Check couldn’t continue',
}
const reason = (code: string) => REASONS[code] ?? (code.startsWith('RED_FLAG:') ? `Red flag (${code.slice(9).replace(/_/g, ' ')})` : code.replace(/_/g, ' ').toLowerCase())

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(id)
  }, [ms])
  return now
}

function SlaChip({ due, status, now }: { due: number | null; status: string; now: number }) {
  if (!due || status === 'resolved' || status === 'cancelled') return null
  const left = due - now
  const mins = Math.round(Math.abs(left) / 60_000)
  const text = mins >= 120 ? `${Math.round(mins / 60)} h` : `${mins} min`
  const tone = left < 0 ? 'bg-red-600 text-white' : left < 2 * 3_600_000 ? 'bg-amber-200 text-amber-950 dark:bg-amber-400 dark:text-rh-ink' : 'bg-rh-lime/30 text-pt-ink'
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums', tone)}>
      <Clock className="h-3 w-3" aria-hidden />
      {left < 0 ? `${text} late` : `${text} left`}
    </span>
  )
}

const waLink = (phone: string) => `https://wa.me/${phone.replace(/[^\d]/g, '')}`
const when = (at: number) => new Date(at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })

export default function CareCasesPage() {
  const am = useQuery(refs.am, {})
  const [view, setView] = useState<View>('open')
  const rows = useQuery(refs.queue, am ? { view } : 'skip')
  const [selected, setSelected] = useState<string | null>(null)
  const now = useNow()

  if (am === undefined) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-pt-muted" /></div>
  if (!am) {
    return (
      <div className="space-y-6">
        <PageHeader title="Care cases" />
        <Panel>
          <EmptyState icon={<Stethoscope />} title="For Rehabify Care clinicians" description="An admin adds physiotherapists to Rehabify Care. Once you're added, HMO members who need a physiotherapist appear here." />
        </Panel>
      </div>
    )
  }

  const urgent = (rows ?? []).filter((r) => r.priority === 'urgent' && r.status !== 'resolved' && r.status !== 'cancelled').length
  const late = (rows ?? []).filter((r) => r.slaDueAt && r.slaDueAt < now && r.status === 'open').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Rehabify Care"
        title={<span className="inline-flex items-center gap-2">Care cases <NewTag since={CARE_CASES_SINCE} /></span>}
        description="HMO members whose check needs a physiotherapist, urgent first. Their answers are already here: confirm them, never ask again."
      />

      {view !== 'closed' && (urgent > 0 || late > 0) && (
        <div className="flex items-center gap-3 rounded-2xl bg-red-600 px-4 py-3 text-sm font-semibold text-white">
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
          {urgent > 0 ? `${urgent} urgent ${urgent === 1 ? 'case needs' : 'cases need'} a call now.` : ''} {late > 0 ? `${late} past ${late === 1 ? 'its' : 'their'} response time.` : ''}
        </div>
      )}

      <div className="flex gap-2" role="tablist" aria-label="Which cases">
        {(['open', 'mine', 'closed'] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => {
              setView(v)
              setSelected(null)
            }}
            className={cn('rounded-full px-4 py-2 text-sm font-semibold transition-colors', view === v ? 'bg-pt-ink text-pt-canvas' : 'bg-pt-sunken text-pt-muted hover:text-pt-ink')}
          >
            {v === 'open' ? 'Open' : v === 'mine' ? 'Mine' : 'Closed'}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Panel className={cn(selected && 'hidden lg:block')}>
          {rows === undefined ? (
            <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-pt-muted" /></div>
          ) : rows.length === 0 ? (
            <EmptyState icon={<CheckCircle2 />} title={view === 'closed' ? 'No closed cases yet' : 'Nothing waiting'} description={view === 'closed' ? undefined : 'New cases appear here, and you get an alert.'} />
          ) : (
            <ul className="divide-y divide-pt-line">
              {rows.map((r) => (
                <li key={r.caseRef}>
                  <button
                    type="button"
                    onClick={() => setSelected(r.caseRef)}
                    className={cn('flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-pt-hover', selected === r.caseRef && 'bg-pt-sunken')}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={PRIORITY[r.priority].tone} dot>
                        {PRIORITY[r.priority].label}
                      </StatusBadge>
                      <span className="font-mono text-xs font-semibold text-pt-ink">{r.caseRef}</span>
                      <SlaChip due={r.slaDueAt} status={r.status} now={now} />
                      {r.isDemo && <StatusBadge tone="violet">Demo</StatusBadge>}
                    </div>
                    <p className="text-sm font-medium text-pt-ink">{r.reasonCodes.slice(0, 2).map(reason).join(' · ') || (r.fromPlan ? 'From a self-guided plan' : 'Needs a physiotherapist')}</p>
                    <p className="text-xs text-pt-muted">
                      {r.orgName} · {STATUS[r.status] ?? r.status}
                      {r.assignee ? ` · ${r.mine ? 'you' : r.assignee}` : ''}
                      {r.channel ? ` · ${CHANNEL[r.channel] ?? r.channel}` : ''}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {selected ? <CaseDetail key={selected} caseRef={selected} onClose={() => setSelected(null)} now={now} /> : (
          <Panel className="hidden lg:block">
            <EmptyState icon={<FileText />} title="Pick a case" description="Opening a case is recorded, because it shows health answers and the member's number." />
          </Panel>
        )}
      </div>
    </div>
  )
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-pt-faint [&_svg]:h-4 [&_svg]:w-4">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  )
}

function CaseDetail({ caseRef, onClose, now }: { caseRef: string; onClose: () => void; now: number }) {
  const open = useMutation(refs.open)
  const accept = useMutation(refs.accept)
  const contacted = useMutation(refs.contacted)
  const schedule = useMutation(refs.schedule)
  const addNote = useMutation(refs.note)
  const resolve = useMutation(refs.resolve)
  const release = useMutation(refs.release)
  const refer = useMutation(refs.refer)
  const [visitMode, setVisitMode] = useState<'video' | 'in_person' | 'home'>('video')
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [panel, setPanel] = useState<'none' | 'schedule' | 'resolve' | 'release' | 'refer'>('none')
  const [note, setNote] = useState('')
  const [at, setAt] = useState('')
  const [disposition, setDisposition] = useState('resolved')

  const reload = useMemo(
    () => async () => {
      try {
        setD(await open({ caseRef }))
      } catch (e) {
        setError((e as { data?: string })?.data ?? 'Couldn’t open this case.')
      }
    },
    [open, caseRef]
  )
  useEffect(() => void reload(), [reload])

  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await fn()
      toast.success(done)
      setPanel('none')
      setNote('')
      await reload()
    } catch (e) {
      toast.error((e as { data?: string })?.data ?? 'Couldn’t do that. Try again.')
    } finally {
      setBusy(null)
    }
  }

  if (error) return <Panel><EmptyState icon={<AlertTriangle />} title={error} /></Panel>
  if (!d) return <Panel><div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-pt-muted" /></div></Panel>

  const closed = d.status === 'resolved' || d.status === 'cancelled'
  const btn = cn(primaryButtonClass, 'h-10 gap-2 px-4 text-sm')
  const soft = cn(softButtonClass, 'h-10 gap-2 px-4 text-sm')

  return (
    <Panel bodyClassName="space-y-6 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={PRIORITY[d.priority].tone} dot>{PRIORITY[d.priority].label}</StatusBadge>
            <span className="font-mono text-sm font-semibold text-pt-ink">{d.caseRef}</span>
            <SlaChip due={d.slaDueAt} status={d.status} now={now} />
            {d.isDemo && <StatusBadge tone="violet">Demo</StatusBadge>}
          </div>
          <p className="text-sm text-pt-muted">
            {STATUS[d.status] ?? d.status} · opened {when(d.createdAt)}
            {d.assignee ? ` · ${d.mine ? 'yours' : d.assignee}` : ''}
          </p>
        </div>
        <button type="button" onClick={onClose} className="rounded-full p-2 text-pt-muted hover:bg-pt-hover lg:hidden" aria-label="Back to the list">
          <X className="h-5 w-5" />
        </button>
      </div>

      {d.priority === 'urgent' && !closed && (
        <div className="flex gap-3 rounded-2xl bg-red-600 p-4 text-sm text-white">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p>Urgent: call the member now. The member was told to call Rehabify on 0806 152 5811 or go to the nearest hospital.{d.org?.emergencyNumber ? ` Their HMO's emergency line: ${d.org.emergencyNumber}.` : ''}</p>
        </div>
      )}

      <div className="grid gap-4 rounded-2xl bg-pt-sunken p-4 sm:grid-cols-2">
        <div>
          <p className="text-lg font-semibold text-pt-ink">{d.member.name ?? 'Member'}</p>
          <p className="text-sm text-pt-muted">
            {[d.member.rhId, d.member.enroleeRef ? `HMO ID ${d.member.enroleeRef}` : null, d.member.age ? `${d.member.age} years` : null].filter(Boolean).join(' · ')}
          </p>
          <p className="text-sm text-pt-muted">{d.org?.name ?? 'Rehabify Care'}</p>
          {d.contactPreference && (
            <p className="mt-1 text-sm text-pt-ink">
              Prefers {CHANNEL[d.contactPreference.channel] ?? d.contactPreference.channel}
              {d.contactPreference.bestTime ? `, ${d.contactPreference.bestTime}` : ''}
            </p>
          )}
        </div>
        {d.member.phone && (
          <div className="flex flex-wrap items-start gap-2 sm:justify-end">
            <a href={`tel:${d.member.phone}`} className={btn}><Phone className="h-4 w-4" /> Call</a>
            <a href={waLink(d.member.phone)} target="_blank" rel="noopener noreferrer" className={soft}><WhatsApp className="h-4 w-4" /> WhatsApp</a>
          </div>
        )}
      </div>

      {!closed && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {d.status === 'open' && (
              <button type="button" className={btn} disabled={!!busy} onClick={() => void run('accept', () => accept({ caseRef }), 'Case accepted: it’s yours')}>
                {busy === 'accept' && <Loader2 className="h-4 w-4 animate-spin" />} Accept
              </button>
            )}
            <button type="button" className={soft} disabled={!!busy} onClick={() => void run('contacted', () => contacted({ caseRef, note: note || undefined }), 'Marked as contacted')}>
              {busy === 'contacted' && <Loader2 className="h-4 w-4 animate-spin" />} Contacted
            </button>
            <button type="button" className={soft} onClick={() => setPanel(panel === 'schedule' ? 'none' : 'schedule')}>Schedule</button>
            <button type="button" className={soft} onClick={() => setPanel(panel === 'resolve' ? 'none' : 'resolve')}>Close case</button>
            {d.canRefer && <button type="button" className={soft} onClick={() => setPanel(panel === 'refer' ? 'none' : 'refer')}>Refer for a visit <NewTag since={SOAP_REFER_SINCE} /></button>}
            {d.canRelease && <button type="button" className={soft} onClick={() => setPanel(panel === 'release' ? 'none' : 'release')}>Release to a self-guided plan</button>}
          </div>
          {panel !== 'none' && (
            <div className="space-y-3 rounded-2xl border border-pt-line p-4">
              {panel === 'schedule' && (
                <label className="block text-sm font-medium text-pt-ink">
                  When
                  <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="mt-1 block w-full rounded-xl border border-pt-line bg-pt-surface px-3 py-2 text-sm text-pt-ink" />
                </label>
              )}
              {panel === 'refer' && (
                <div className="space-y-2">
                  <p className="text-sm text-pt-muted">Rehabify&apos;s care team pairs the member with a nearby physio and books the visit. The case closes as referred.</p>
                  <label className="block text-sm font-medium text-pt-ink">
                    Visit
                    <select value={visitMode} onChange={(e) => setVisitMode(e.target.value as typeof visitMode)} className="mt-1 block w-full rounded-xl border border-pt-line bg-pt-surface px-3 py-2 text-sm text-pt-ink">
                      <option value="video">Video visit</option>
                      <option value="in_person">Clinic visit</option>
                      <option value="home">Home visit</option>
                    </select>
                  </label>
                </div>
              )}
              {panel === 'resolve' && (
                <label className="block text-sm font-medium text-pt-ink">
                  How it ended
                  <select value={disposition} onChange={(e) => setDisposition(e.target.value)} className="mt-1 block w-full rounded-xl border border-pt-line bg-pt-surface px-3 py-2 text-sm text-pt-ink">
                    <option value="resolved">Resolved</option>
                    <option value="referred">Referred on</option>
                    <option value="unable_to_contact">Couldn’t reach the member</option>
                  </select>
                </label>
              )}
              <label className="block text-sm font-medium text-pt-ink">
                {panel === 'release' ? 'Why a self-guided plan is right' : panel === 'resolve' ? 'Closing note' : panel === 'refer' ? 'What the visit is for' : 'Note (optional)'}
                <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 block w-full rounded-xl border border-pt-line bg-pt-surface px-3 py-2 text-sm text-pt-ink" />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={btn}
                  disabled={!!busy}
                  onClick={() => {
                    if (panel === 'schedule') {
                      const ms = at ? new Date(at).getTime() : NaN
                      void run('schedule', () => schedule({ caseRef, at: ms, note: note || undefined }), 'Scheduled')
                    } else if (panel === 'resolve') void run('resolve', () => resolve({ caseRef, disposition, note }), 'Case closed')
                    else if (panel === 'refer') void run('refer', () => refer({ caseRef, mode: visitMode, note }), 'Referred: the care team books the visit')
                    else void run('release', () => release({ caseRef, note }), 'Released: Joy sends the plan')
                  }}
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save
                </button>
                <button type="button" className={soft} onClick={() => setPanel('none')}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
      {closed && d.resolutionNote && <p className="rounded-2xl bg-pt-sunken p-4 text-sm text-pt-ink">Closed{d.disposition ? ` (${d.disposition.replace(/_/g, ' ')})` : ''}: {d.resolutionNote}</p>}

      <Section title="Why they're here" icon={<Activity />}>
        <div className="flex flex-wrap gap-2">
          {d.reasonCodes.map((c) => <StatusBadge key={c} tone={c.includes('RED_FLAG') || c.includes('URGENT') ? 'red' : 'amber'}>{reason(c)}</StatusBadge>)}
        </div>
        {d.pathway && (
          <p className="text-xs text-pt-faint">
            {d.pathway.title} v{d.pathway.version}{d.pathway.status !== 'published' ? ' (draft, before clinical sign-off)' : ''} · rules {d.ruleIds.join(', ') || 'none'}
          </p>
        )}
      </Section>

      {d.handover && (
        <Section title="Handover (S/O/A/P)" icon={<FileText />}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['subjective', 'objective', 'assessment', 'plan'] as const).map((k) => (
              <div key={k} className="rounded-2xl border border-pt-line p-3">
                <p className="mb-1 text-xs font-bold uppercase text-pt-faint">{k[0].toUpperCase()} · {k}</p>
                <ul className="space-y-1 text-sm text-pt-ink">
                  {d.handover![k].length ? d.handover![k].map((line, i) => <li key={i}>{line}</li>) : <li className="text-pt-faint">Nothing recorded</li>}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}

      <SoapNote d={d} closed={closed} onSaved={reload} />

      {d.answers.length > 0 && (
        <Section title="Answers already collected" icon={<CheckCircle2 />}>
          <p className="text-xs text-pt-muted">Confirm these with the member. Don’t ask them to repeat the check.</p>
          <dl className="divide-y divide-pt-line rounded-2xl border border-pt-line">
            {d.answers.map((a) => (
              <div key={a.nodeId} className="grid gap-1 px-3 py-2 sm:grid-cols-2">
                <dt className="text-sm text-pt-muted">{a.question}</dt>
                <dd className="text-sm font-medium text-pt-ink">{a.answer}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {d.plan && (
        <Section title="Self-guided plan" icon={<Dumbbell />}>
          <p className="text-sm text-pt-ink">
            {d.plan.weeks}-week plan, {d.plan.status}. Pain {d.plan.baselinePain ?? '?'} at the start, {d.plan.latestPain ?? '?'} now.
            {d.plan.whatsapp ? ' Joy checks in on WhatsApp.' : ' No WhatsApp check-ins.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {d.plan.checkIns.map((c) => (
              <StatusBadge key={c.day} tone={c.level === 'URGENT_MEDICAL' ? 'red' : c.level === 'CLINICIAN' ? 'amber' : c.status === 'completed' ? 'green' : 'neutral'}>
                Day {c.day}: {c.status === 'completed' ? `pain ${c.pain ?? '?'}` : c.status}
              </StatusBadge>
            ))}
          </div>
        </Section>
      )}

      <Section title="Timeline" icon={<Clock />}>
        <ol className="space-y-1.5 text-sm">
          {d.timeline.map((t, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-28 shrink-0 text-pt-faint tabular-nums">{when(t.at)}</span>
              <span className="text-pt-ink">{t.label}{t.detail ? ` · ${t.detail}` : ''}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Notes" icon={<MessageCircle />}>
        {d.notes.length > 0 ? (
          <ul className="space-y-2">
            {d.notes.map((n, i) => (
              <li key={i} className={cn('rounded-2xl p-3 text-sm', n.author === 'member' ? 'bg-rh-lime/15' : 'bg-pt-sunken')}>
                <p className="mb-0.5 text-xs font-semibold text-pt-muted">{n.author === 'member' ? 'From the member' : n.by ?? 'Clinician'} · {when(n.at)}</p>
                <p className="whitespace-pre-wrap text-pt-ink">{n.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-pt-faint">No notes yet.</p>
        )}
        {!closed && panel === 'none' && (
          <div className="flex gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" className="min-w-0 flex-1 rounded-xl border border-pt-line bg-pt-surface px-3 py-2 text-sm text-pt-ink" />
            <button type="button" className={soft} disabled={!note.trim() || !!busy} onClick={() => void run('note', () => addNote({ caseRef, note }), 'Note added')}>Add</button>
          </div>
        )}
      </Section>
    </Panel>
  )
}

const SOAP_PARTS = [
  { key: 'subjective', label: 'S · Subjective' },
  { key: 'objective', label: 'O · Objective' },
  { key: 'assessment', label: 'A · Assessment' },
  { key: 'plan', label: 'P · Plan' },
] as const
type SoapKey = (typeof SOAP_PARTS)[number]['key']

/** "Start SOAP note": the handover, prefilled into an editable S/O/A/P note saved on the case. */
function SoapNote({ d, closed, onSaved }: { d: Detail; closed: boolean; onSaved: () => Promise<void> }) {
  const save = useMutation(refs.saveSoap)
  const prefill = (): Record<SoapKey, string> =>
    d.soapNote
      ? { subjective: d.soapNote.subjective, objective: d.soapNote.objective, assessment: d.soapNote.assessment, plan: d.soapNote.plan }
      : {
          subjective: (d.handover?.subjective ?? []).join('\n'),
          objective: (d.handover?.objective ?? []).join('\n'),
          assessment: (d.handover?.assessment ?? []).join('\n'),
          plan: (d.handover?.plan ?? []).join('\n'),
        }
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState<Record<SoapKey, string>>(prefill)
  const [busy, setBusy] = useState(false)
  const asText = (t: Record<SoapKey, string>) => SOAP_PARTS.map((p) => `${p.label}\n${t[p.key]}`).join('\n\n')
  return (
    <Section title="SOAP note" icon={<FileText />}>
      {!editing ? (
        <div className="flex flex-wrap items-center gap-2">
          {d.soapNote ? (
            <p className="text-sm text-pt-muted">Saved {when(d.soapNote.at)}.</p>
          ) : (
            <p className="text-sm text-pt-muted">Start from the handover: the member&apos;s answers are already filled in.</p>
          )}
          {!closed && (
            <button type="button" className={cn(primaryButtonClass, 'h-9 gap-2 px-4 text-sm')} onClick={() => { setText(prefill()); setEditing(true) }}>
              {d.soapNote ? 'Edit SOAP note' : 'Start SOAP note'} <NewTag since={SOAP_REFER_SINCE} />
            </button>
          )}
          {d.soapNote && (
            <button type="button" className={cn(softButtonClass, 'h-9 px-4 text-sm')} onClick={() => void navigator.clipboard.writeText(asText(prefill())).then(() => toast.success('SOAP note copied'))}>
              Copy
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {SOAP_PARTS.map((p) => (
            <label key={p.key} className="block text-sm font-medium text-pt-ink">
              {p.label}
              <textarea
                rows={p.key === 'subjective' ? 6 : 3}
                value={text[p.key]}
                onChange={(e) => setText((t) => ({ ...t, [p.key]: e.target.value }))}
                className="mt-1 block w-full rounded-xl border border-pt-line bg-pt-surface px-3 py-2 text-sm text-pt-ink"
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={cn(primaryButtonClass, 'h-10 gap-2 px-4 text-sm')}
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await save({ caseRef: d.caseRef, ...text })
                  toast.success('SOAP note saved')
                  setEditing(false)
                  await onSaved()
                } catch (e) {
                  toast.error((e as { data?: string })?.data ?? 'Couldn’t save the note.')
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save note
            </button>
            <button type="button" className={cn(softButtonClass, 'h-10 px-4 text-sm')} onClick={() => void navigator.clipboard.writeText(asText(text)).then(() => toast.success('SOAP note copied'))}>
              Copy
            </button>
            <button type="button" className={cn(softButtonClass, 'h-10 px-4 text-sm')} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </Section>
  )
}
