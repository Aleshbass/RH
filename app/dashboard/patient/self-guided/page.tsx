'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  ArrowRight,
  CheckCircle,
  ChevronDown,
  Dumbbell,
  HeartPulse,
  Lightbulb,
  Loader2,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  TriangleAlert,
} from '@/components/icons'
import {
  EmptyState,
  IconChip,
  LoadingBlocks,
  PageContainer,
  PageHeader,
  Panel,
  StatusBadge,
  accentButtonClass,
  dangerButtonClass,
  fieldClass,
  secondaryButtonClass,
  softButtonClass,
} from '@/components/patient/ui'
import {
  selfGuidedRefs,
  type Adherence,
  type Change,
  type CheckInResult,
  type MyProgramme,
  type ProgrammeView,
  type StageView,
} from '@/components/selfGuided/refs'
import { cn } from '@/lib/utils'

const CARE_PLAN = '/dashboard/patient/treatment-plans'
const FIND_A_PHYSIO = '/find-a-physio'
const REHABIFY_PHONE = '0806 152 5811'

const day = (t: number) => format(t, 'EEE d MMM')
const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}

/**
 * Self-guided programmes: six weeks of exercises a patient follows on their own, with a safety
 * check to start and a weekly check-in that sends them to a physio when it isn't going well
 * (convex/selfGuided.ts).
 */
export default function SelfGuidedPage() {
  const data = useQuery(selfGuidedRefs.myProgramme, {})

  return (
    <PageContainer>
      <PageHeader
        title="Self-guided programme"
        description="Six weeks of exercises you follow at home, with a short check-in every week"
        info="For mild, everyday aches. You answer a few safety questions first. Your exercises get harder every two weeks when things are going well, and if your pain goes up or doesn't improve we'll help you see a physio."
      />
      {data === undefined ? (
        <LoadingBlocks rows={3} />
      ) : data === null ? (
        <Panel>
          <EmptyState icon={Dumbbell} title="Only for patients" description="Self-guided programmes are on patient accounts." />
        </Panel>
      ) : data.current?.status === 'active' ? (
        <ActiveProgramme data={data} current={data.current} />
      ) : (
        <Choose data={data} />
      )}
    </PageContainer>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Choosing and starting
// ─────────────────────────────────────────────────────────────────────────────

function Choose({ data }: { data: MyProgramme }) {
  const [starting, setStarting] = useState<ProgrammeView | null>(null)
  const current = data.current
  const waiting = current?.status === 'referred' && current.restartFrom !== null && current.restartFrom > Date.now()

  if (starting) return <StartFlow programme={starting} data={data} onCancel={() => setStarting(null)} />

  return (
    <div className="space-y-4">
      {current && <EndedCard current={current} />}

      {data.offered.length === 0 ? (
        !current && (
          <Panel>
            <EmptyState
              icon={Dumbbell}
              title="Not available yet"
              description="Self-guided programmes are coming soon. If you're in pain now, a physio can help."
              action={
                <Button asChild className={cn(accentButtonClass, 'h-10 px-4')}>
                  <Link href={FIND_A_PHYSIO}>Find a physio</Link>
                </Button>
              }
            />
          </Panel>
        )
      ) : (
        <>
          {data.demoPreview && (
            <p className="rounded-2xl bg-pt-sunken px-4 py-3 text-xs text-pt-muted">
              Demo account: you can see draft programmes that aren&apos;t signed off yet. Real patients only see signed-off programmes.
            </p>
          )}
          <Panel
            title="How it works"
            description="Free while we pilot it. It's general exercise advice, not a diagnosis."
          >
            <ol className="grid gap-3 sm:grid-cols-3">
              {[
                { icon: ShieldCheck, title: 'Safety check', body: 'A few questions to make sure self-guided exercise is right for you.' },
                { icon: Dumbbell, title: 'Your exercises', body: 'Shown in 3D in My care plan. They get harder every two weeks.' },
                { icon: HeartPulse, title: 'Weekly check-in', body: 'Two minutes. If pain goes up or stays the same, we help you see a physio.' },
              ].map((step, i) => (
                <li key={step.title} className="flex gap-3 rounded-2xl bg-pt-sunken p-3">
                  <IconChip icon={step.icon} tone={i === 2 ? 'rose' : 'green'} size="sm" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-pt-ink">{step.title}</span>
                    <span className="block text-xs text-pt-muted">{step.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.offered.map((programme) => (
              <ProgrammeCard key={programme.key} programme={programme} disabled={waiting} onStart={() => setStarting(programme)} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function ProgrammeCard({ programme, disabled, onStart }: { programme: ProgrammeView; disabled: boolean; onStart: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Panel title={programme.title} description={`${programme.weeks} weeks`} bodyClassName="flex flex-col gap-3 px-5 pb-5 pt-2 sm:px-6">
      <p className="text-sm text-pt-muted">{programme.summary}</p>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">Suits</p>
        <ul className="mt-1 space-y-1">
          {programme.forWho.map((line) => (
            <li key={line} className="flex gap-2 text-sm text-pt-ink">
              <CheckCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-pt-green-fg" />
              {line}
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 self-start text-sm font-medium text-pt-muted hover:text-pt-ink"
        aria-expanded={open}
      >
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
        {open ? 'Hide the six weeks' : 'See the six weeks'}
      </button>
      {open && (
        <div className="space-y-3">
          {programme.phases.map((stage) => (
            <StageSummary key={stage.number} stage={stage} />
          ))}
        </div>
      )}
      <div className="mt-auto pt-1">
        <Button onClick={onStart} disabled={disabled} className={cn(accentButtonClass, 'h-10 w-full')}>
          Start this programme
        </Button>
      </div>
    </Panel>
  )
}

function StageSummary({ stage }: { stage: StageView }) {
  return (
    <div className="rounded-2xl bg-pt-sunken p-3">
      <p className="text-xs font-semibold text-pt-ink">
        Weeks {stage.weeks[0]} to {stage.weeks[1]}: {stage.title}
      </p>
      <p className="text-xs text-pt-muted">{stage.aim}</p>
      <ul className="mt-1.5 space-y-0.5">
        {stage.exercises.map((exercise) => (
          <li key={exercise.slug} className="text-xs text-pt-ink">
            {exercise.name} <span className="text-pt-faint">· {exercise.dose}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function StartFlow({ programme, data, onCancel }: { programme: ProgrammeView; data: MyProgramme; onCancel: () => void }) {
  const start = useMutation(selfGuidedRefs.start)
  const checks = [...data.generalChecks, ...programme.extraChecks]
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [flags, setFlags] = useState<string[]>([])
  const [noneApply, setNoneApply] = useState(false)
  const [pain, setPain] = useState<number | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<{ urgent: boolean; reason: string } | null>(null)

  const toggle = (id: string) => {
    setNoneApply(false)
    setFlags((current) => (current.includes(id) ? current.filter((f) => f !== id) : [...current, id]))
  }

  const submit = async () => {
    if (pain === null) return
    setBusy(true)
    try {
      const result = await start({ key: programme.key, flags, pain, agreed })
      if (result.started) {
        toast.success(`${programme.title} programme started. Your first exercises are in My care plan.`)
      } else {
        setRefused({ urgent: result.urgent, reason: result.reason })
      }
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (refused) return <RefusedCard urgent={refused.urgent} onBack={onCancel} />

  // Safety answers or high pain refuse on the server too; saying so here saves a step
  const answeredSafety = noneApply || flags.length > 0

  return (
    <Panel
      title={`Start: ${programme.title}`}
      description={`Step ${step} of 3`}
      actions={
        <Button variant="ghost" onClick={onCancel} className={cn(softButtonClass, 'h-9 px-3')}>
          Cancel
        </Button>
      }
    >
      {step === 1 && (
        <div className="space-y-3">
          <p className="text-sm text-pt-ink">Do you have any of these right now?</p>
          <ul className="space-y-2">
            {checks.map((check) => (
              <li key={check.id}>
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-pt-line p-3 hover:bg-pt-hover">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-[#00cd0f]"
                    checked={flags.includes(check.id)}
                    onChange={() => toggle(check.id)}
                  />
                  <span className="text-sm text-pt-ink">{check.text}</span>
                </label>
              </li>
            ))}
            <li>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-pt-line-strong bg-pt-sunken p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[#00cd0f]"
                  checked={noneApply}
                  onChange={(e) => {
                    setNoneApply(e.target.checked)
                    if (e.target.checked) setFlags([])
                  }}
                />
                <span className="text-sm font-semibold text-pt-ink">None of these apply to me</span>
              </label>
            </li>
          </ul>
          <div className="flex justify-end">
            <Button
              disabled={!answeredSafety}
              onClick={() => (flags.length > 0 ? void submitFlags() : setStep(2))}
              className={cn(accentButtonClass, 'h-10 px-5')}
            >
              Continue
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <p className="text-sm text-pt-ink">How bad is your pain today, on average?</p>
          <PainPicker value={pain} onChange={setPain} />
          {pain !== null && pain >= data.stopPain && (
            <p className="rounded-2xl bg-pt-rose-bg px-3 py-2 text-sm text-pt-rose-fg">
              Pain this high needs a physio to look at it first. You can still continue and we&apos;ll help you book.
            </p>
          )}
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => setStep(1)} className={cn(softButtonClass, 'h-10 px-4')}>
              Back
            </Button>
            <Button
              disabled={pain === null || busy}
              onClick={() => (pain !== null && pain >= data.stopPain ? void submit() : setStep(3))}
              className={cn(accentButtonClass, 'h-10 px-5')}
            >
              Continue
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <PainGuide data={data} />
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-pt-line p-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#00cd0f]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span className="text-sm text-pt-ink">
              I understand this is general exercise advice, not a diagnosis. I&apos;ll stop and tell Rehabify if my pain gets worse or
              any of the warning signs start.
            </span>
          </label>
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => setStep(2)} className={cn(softButtonClass, 'h-10 px-4')}>
              Back
            </Button>
            <Button disabled={!agreed || busy} onClick={() => void submit()} className={cn(accentButtonClass, 'h-10 px-5')}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Start my programme
            </Button>
          </div>
        </div>
      )}
    </Panel>
  )

  // A "yes" to a safety question: the server records it and tells the care team
  async function submitFlags() {
    setBusy(true)
    try {
      const result = await start({ key: programme.key, flags, pain: 0, agreed: false })
      if (!result.started) setRefused({ urgent: result.urgent, reason: result.reason })
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
}

function RefusedCard({ urgent, onBack }: { urgent: boolean; onBack: () => void }) {
  return (
    <Panel>
      <div className="flex flex-col items-center gap-3 px-2 py-6 text-center">
        <IconChip icon={urgent ? TriangleAlert : ShieldAlert} tone="rose" size="lg" />
        {urgent ? (
          <>
            <p className="text-lg font-semibold text-pt-ink">Please get urgent care now</p>
            <p className="max-w-md text-sm text-pt-muted">
              What you&apos;ve told us needs a doctor today. Go to the nearest hospital emergency department, or call Rehabify on{' '}
              {REHABIFY_PHONE} and we&apos;ll help.
            </p>
            <Button asChild className={cn(accentButtonClass, 'h-10 px-5')}>
              <a href={`tel:${REHABIFY_PHONE.replace(/\s/g, '')}`}>
                <Phone className="mr-2 h-4 w-4" />
                Call Rehabify
              </a>
            </Button>
          </>
        ) : (
          <>
            <p className="text-lg font-semibold text-pt-ink">A physio should see you first</p>
            <p className="max-w-md text-sm text-pt-muted">
              Self-guided exercise isn&apos;t the right start for this. Our care team has been told and will help you book a physio.
            </p>
            <Button asChild className={cn(accentButtonClass, 'h-10 px-5')}>
              <Link href={FIND_A_PHYSIO}>
                <Search className="mr-2 h-4 w-4" />
                Find a physio
              </Link>
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={onBack} className={cn(softButtonClass, 'h-9 px-4')}>
          Back
        </Button>
      </div>
    </Panel>
  )
}

function EndedCard({ current }: { current: NonNullable<MyProgramme['current']> }) {
  if (current.status === 'completed') {
    return (
      <Panel>
        <div className="flex items-start gap-3">
          <IconChip icon={CheckCircle} tone="green" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-pt-ink">You finished the {current.title.toLowerCase()} programme</p>
            <p className="text-sm text-pt-muted">
              Well done. Your last set of exercises stays in My care plan: keep doing them two or three times a week to stay strong.
            </p>
            <Link href={CARE_PLAN} className="inline-flex items-center gap-1 text-sm font-semibold text-pt-ink hover:underline">
              Open My care plan <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </Panel>
    )
  }
  if (current.status === 'referred') {
    return (
      <Panel className="border-pt-rose-fg/30">
        <div className="flex items-start gap-3">
          <IconChip icon={ShieldAlert} tone="rose" />
          <div className="min-w-0 space-y-2">
            <p className="font-semibold text-pt-ink">Please pause your exercises and see a physio</p>
            <p className="text-sm text-pt-muted">
              {current.endReason ? `${current.endReason}. ` : ''}A physio should look at this before you carry on. Our care team has
              been told and will help you book.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild className={cn(accentButtonClass, 'h-10 px-4')}>
                <Link href={FIND_A_PHYSIO}>Find a physio</Link>
              </Button>
              <Button asChild variant="outline" className={cn(secondaryButtonClass, 'h-10 px-4')}>
                <a href={`tel:${REHABIFY_PHONE.replace(/\s/g, '')}`}>Call {REHABIFY_PHONE}</a>
              </Button>
            </div>
            {current.restartFrom && current.restartFrom > Date.now() && (
              <p className="text-xs text-pt-faint">You can start a self-guided programme again from {day(current.restartFrom)}.</p>
            )}
          </div>
        </div>
      </Panel>
    )
  }
  return (
    <Panel>
      <p className="text-sm text-pt-muted">
        Your {current.title.toLowerCase()} programme stopped{current.endedAt ? ` on ${day(current.endedAt)}` : ''}
        {current.endReason ? ` (${current.endReason.toLowerCase()})` : ''}. You can start one again below.
      </p>
    </Panel>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// On a programme
// ─────────────────────────────────────────────────────────────────────────────

function ActiveProgramme({ data, current }: { data: MyProgramme; current: NonNullable<MyProgramme['current']> }) {
  const percent = Math.round((Math.min(current.week, current.weeks) / current.weeks) * 100)
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="space-y-4">
        <Panel>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">Self-guided</p>
              <h2 className="text-xl font-semibold tracking-tight text-pt-ink">{current.title}</h2>
              <p className="text-sm text-pt-muted">
                Week {current.week} of {current.weeks}
                {current.stage ? ` · ${current.stage.title}` : ''}
              </p>
            </div>
            <Button asChild className={cn(accentButtonClass, 'h-10 px-4')}>
              <Link href={CARE_PLAN}>
                <Dumbbell className="mr-2 h-4 w-4" />
                Today&apos;s exercises
              </Link>
            </Button>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-pt-sunken" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-pt-accent" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 text-xs text-pt-muted">
            Pain when you started: {current.baselinePain}/10
            {current.latestPain !== null && current.history.length > 0 ? ` · Last check-in: ${current.latestPain}/10` : ''}
          </p>
        </Panel>

        <CheckInPanel current={current} />

        {current.stage && <StagePanel stage={current.stage} next={current.nextStage} />}

        <History rows={current.history} />
      </div>

      <div className="space-y-4">
        <FlarePanel />
        <Panel title="Pain guide" description="While you exercise">
          <PainGuide data={data} compact />
        </Panel>
        <Panel title="Good to know">
          <ul className="space-y-3">
            {data.education.map((item) => (
              <li key={item.title}>
                <p className="text-sm font-semibold text-pt-ink">{item.title}</p>
                <p className="text-sm text-pt-muted">{item.body}</p>
              </li>
            ))}
          </ul>
        </Panel>
        <StopPanel />
      </div>
    </div>
  )
}

function StagePanel({ stage, next }: { stage: StageView; next: StageView | null }) {
  return (
    <Panel title={`Weeks ${stage.weeks[0]} to ${stage.weeks[1]}: ${stage.title}`} description={stage.aim}>
      <ul className="divide-y divide-pt-line">
        {stage.exercises.map((exercise) => (
          <li key={exercise.slug} className="flex items-start gap-3 py-2.5">
            <IconChip icon={Dumbbell} tone="neutral" size="sm" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-pt-ink">{exercise.name}</span>
              <span className="block text-xs text-pt-muted">
                {exercise.dose}
                {exercise.note ? ` · ${exercise.note}` : ''}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {stage.tips.length > 0 && (
        <div className="mt-3 space-y-1.5 rounded-2xl bg-pt-sunken p-3">
          {stage.tips.map((tip) => (
            <p key={tip} className="flex gap-2 text-sm text-pt-ink">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-pt-faint" />
              {tip}
            </p>
          ))}
        </div>
      )}
      {next && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-pt-muted">
          <TrendingUp className="h-3.5 w-3.5" />
          From week {next.weeks[0]}: {next.title.toLowerCase()}, if your check-ins show it&apos;s going well.
        </p>
      )}
    </Panel>
  )
}

const CHANGES: { value: Change; label: string }[] = [
  { value: 'better', label: 'Better' },
  { value: 'same', label: 'About the same' },
  { value: 'worse', label: 'Worse' },
]
const ADHERENCE: { value: Adherence; label: string }[] = [
  { value: 'most', label: 'Most days' },
  { value: 'some', label: 'Some days' },
  { value: 'few', label: 'Hardly at all' },
]

function CheckInPanel({ current }: { current: NonNullable<MyProgramme['current']> }) {
  const checkIn = useMutation(selfGuidedRefs.checkIn)
  const [pain, setPain] = useState<number | null>(null)
  const [change, setChange] = useState<Change | null>(null)
  const [adherence, setAdherence] = useState<Adherence | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CheckInResult | null>(null)
  const slot = current.checkIn

  if (result) {
    return (
      <Panel>
        <CheckInMessage result={result} onDone={() => setResult(null)} />
      </Panel>
    )
  }

  if (!slot?.open) {
    return (
      <Panel>
        <div className="flex items-center gap-3">
          <IconChip icon={HeartPulse} tone="green" size="sm" />
          <p className="text-sm text-pt-muted">
            Your next weekly check-in opens on <span className="font-semibold text-pt-ink">{slot ? day(slot.opensAt) : 'soon'}</span>.
          </p>
        </div>
      </Panel>
    )
  }

  const submit = async () => {
    if (pain === null || !change || !adherence) return
    setBusy(true)
    try {
      setResult(await checkIn({ pain, change, adherence, note: note.trim() || undefined }))
      setPain(null)
      setChange(null)
      setAdherence(null)
      setNote('')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Weekly check-in"
      description={slot.overdue ? 'Due now. It takes two minutes.' : 'Open now. It takes two minutes.'}
      className={cn(slot.overdue && 'ring-1 ring-pt-accent')}
    >
      <div className="space-y-4">
        <Question label="Your pain this week, on average">
          <PainPicker value={pain} onChange={setPain} />
        </Question>
        <Question label="Compared with last week">
          <Chips options={CHANGES} value={change} onChange={setChange} />
        </Question>
        <Question label="How often did you do the exercises?">
          <Chips options={ADHERENCE} value={adherence} onChange={setAdherence} />
        </Question>
        <Question label="Anything else? (optional)">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className={fieldClass} />
        </Question>
        <div className="flex justify-end">
          <Button disabled={pain === null || !change || !adherence || busy} onClick={() => void submit()} className={cn(accentButtonClass, 'h-10 px-5')}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Send check-in
          </Button>
        </div>
      </div>
    </Panel>
  )
}

function CheckInMessage({ result, onDone }: { result: CheckInResult; onDone: () => void }) {
  const content: { tone: 'green' | 'rose' | 'amber'; icon: typeof CheckCircle; title: string; body: ReactNode } =
    result.outcome === 'moved_up'
      ? {
          tone: 'green',
          icon: TrendingUp,
          title: `Great progress: on to "${result.title}"`,
          body: 'Your new exercises are in My care plan. Start gently and build up over the week.',
        }
      : result.outcome === 'completed'
        ? { tone: 'green', icon: CheckCircle, title: 'You finished the six weeks', body: 'Keep doing your exercises two or three times a week.' }
        : result.outcome === 'referred'
          ? {
              tone: 'rose',
              icon: ShieldAlert,
              title: 'Please pause your exercises and see a physio',
              body: `${result.reason}. Our care team has been told and will help you book.`,
            }
          : result.held === 'adherence'
            ? {
                tone: 'amber',
                icon: Dumbbell,
                title: 'Thanks. Same exercises for another week',
                body: 'Try to do them on most days. When you have, they’ll move up at your next check-in.',
              }
            : result.held === 'not_better'
              ? {
                  tone: 'amber',
                  icon: HeartPulse,
                  title: 'Thanks. Same exercises for another week',
                  body: 'Your pain hasn’t settled enough to make them harder yet. If it gets worse, tell us any day.',
                }
              : { tone: 'green', icon: CheckCircle, title: 'Thanks for checking in', body: 'Keep going with this week’s exercises.' }
  return (
    <div className="flex items-start gap-3">
      <IconChip icon={content.icon} tone={content.tone} />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="font-semibold text-pt-ink">{content.title}</p>
        <p className="text-sm text-pt-muted">{content.body}</p>
        <div className="flex flex-wrap gap-2">
          {result.outcome === 'referred' ? (
            <Button asChild className={cn(accentButtonClass, 'h-9 px-4')}>
              <Link href={FIND_A_PHYSIO}>Find a physio</Link>
            </Button>
          ) : (
            <Button asChild className={cn(accentButtonClass, 'h-9 px-4')}>
              <Link href={CARE_PLAN}>Open my exercises</Link>
            </Button>
          )}
          <Button variant="ghost" onClick={onDone} className={cn(softButtonClass, 'h-9 px-4')}>
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}

function FlarePanel() {
  const reportFlare = useMutation(selfGuidedRefs.reportFlare)
  const [open, setOpen] = useState(false)
  const [pain, setPain] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [eased, setEased] = useState(false)

  const submit = async () => {
    if (pain === null) return
    setBusy(true)
    try {
      const result = await reportFlare({ pain, note: note.trim() || undefined })
      if (!result.referred) setEased(true)
      setOpen(false)
      setPain(null)
      setNote('')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel>
      {eased ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-pt-ink">Ease off for a few days</p>
          <p className="text-sm text-pt-muted">
            Do fewer repetitions and smaller movements until it settles. If the pain reaches 7 out of 10 or keeps getting worse, tell us
            again.
          </p>
          <Button variant="ghost" onClick={() => setEased(false)} className={cn(softButtonClass, 'h-9 px-4')}>
            OK
          </Button>
        </div>
      ) : !open ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-pt-ink">Pain getting worse?</p>
          <p className="text-sm text-pt-muted">Tell us any day, not just at your check-in.</p>
          <Button onClick={() => setOpen(true)} className={cn(dangerButtonClass, 'h-9 px-4')}>
            My pain is worse
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-pt-ink">How bad is it right now?</p>
          <PainPicker value={pain} onChange={setPain} />
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="What happened? (optional)"
            className={fieldClass}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} className={cn(softButtonClass, 'h-9 px-4')}>
              Cancel
            </Button>
            <Button disabled={pain === null || busy} onClick={() => void submit()} className={cn(dangerButtonClass, 'h-9 px-4')}>
              Send
            </Button>
          </div>
        </div>
      )}
    </Panel>
  )
}

function StopPanel() {
  const stop = useMutation(selfGuidedRefs.stop)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await stop({})
      toast.success('Programme stopped. You can start one again any time.')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }
  return (
    <div className="px-1">
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-pt-muted">Stop the programme? Its exercises leave My care plan.</span>
          <Button disabled={busy} onClick={() => void submit()} className={cn(dangerButtonClass, 'h-9 px-3')}>
            Stop it
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)} className={cn(softButtonClass, 'h-9 px-3')}>
            Keep going
          </Button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="text-sm font-medium text-pt-faint hover:text-pt-ink">
          Stop this programme
        </button>
      )}
    </div>
  )
}

const OUTCOME: Record<string, { label: string; tone: 'green' | 'amber' | 'rose' | 'neutral' }> = {
  continue: { label: 'Carry on', tone: 'neutral' },
  moved_up: { label: 'Moved up', tone: 'green' },
  completed: { label: 'Finished', tone: 'green' },
  referred: { label: 'See a physio', tone: 'rose' },
  refused: { label: 'Not started', tone: 'rose' },
}

function History({ rows }: { rows: NonNullable<MyProgramme['current']>['history'] }) {
  if (rows.length === 0) return null
  return (
    <Panel title="Your check-ins">
      <ul className="divide-y divide-pt-line">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-pt-ink">
                {row.kind === 'flare' ? 'Pain report' : `Week ${row.week} check-in`} · pain {row.pain}/10
              </span>
              <span className="block text-xs text-pt-muted">
                {day(row.at)}
                {row.change ? ` · ${CHANGES.find((c) => c.value === row.change)?.label.toLowerCase()}` : ''}
                {row.adherence ? ` · ${ADHERENCE.find((a) => a.value === row.adherence)?.label.toLowerCase()}` : ''}
              </span>
            </span>
            <StatusBadge tone={OUTCOME[row.outcome]?.tone ?? 'neutral'}>{OUTCOME[row.outcome]?.label ?? row.outcome}</StatusBadge>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Small pieces
// ─────────────────────────────────────────────────────────────────────────────

function PainGuide({ data, compact = false }: { data: MyProgramme; compact?: boolean }) {
  const tones = ['bg-pt-green-bg text-pt-green-fg', 'bg-pt-amber-bg text-pt-amber-fg', 'bg-pt-rose-bg text-pt-rose-fg']
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5">
        {data.painGuide.map((row, i) => (
          <li key={row.band} className="flex items-start gap-2">
            <span className={cn('shrink-0 rounded-lg px-2 py-0.5 text-xs font-semibold tabular-nums', tones[i] ?? tones[0])}>{row.band}</span>
            <span className="text-sm text-pt-ink">{row.meaning}</span>
          </li>
        ))}
      </ul>
      {!compact && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">We&apos;ll stop the programme and help you see a physio if</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-pt-muted">
            {data.stopRules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Question({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-pt-ink">{label}</p>
      {children}
    </div>
  )
}

function PainPicker({ value, onChange }: { value: number | null; onChange: (pain: number) => void }) {
  return (
    <div>
      <div className="grid grid-cols-11 gap-1" role="radiogroup" aria-label="Pain from 0 to 10">
        {Array.from({ length: 11 }, (_, n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(n)}
            className={cn(
              'h-10 rounded-xl text-sm font-semibold tabular-nums transition',
              value === n ? 'bg-pt-primary text-pt-on-primary' : 'bg-pt-sunken text-pt-ink hover:bg-pt-hover'
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-pt-faint">
        <span>No pain</span>
        <span>Worst pain</span>
      </div>
    </div>
  )
}

function Chips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'h-10 rounded-xl px-4 text-sm font-medium transition',
            value === option.value ? 'bg-pt-primary text-pt-on-primary' : 'bg-pt-sunken text-pt-ink hover:bg-pt-hover'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
