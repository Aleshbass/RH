'use client'

/** /journey/<id>: one patient in five steps, with the next one always the obvious thing to do. */

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Bone, CalendarDays, Check, Dumbbell, Loader2, MessageCircle, Search, type IconComponent } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { journeyById, journeySteps, SKILL_WORDS, strongAndWeak, type Journey, type StepId } from '@/lib/learn/journey'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillLime } from '../shared'
import { errorText, followApi, SIMULATIONS_PATH } from '../sims/simApi'
import { JoinPrompt, Skeleton } from '../social/ui'
import { NextPatient } from '../study/NextPatient'
import { PASTEL, type Pastel } from '../study/play'
import { journeyApi, JOURNEY_SINCE, journeyPath, stepHref, stepText, type JourneyView } from './journeyApi'

const LOOK: Record<StepId, { icon: IconComponent; tint: Pastel }> = {
  see: { icon: Bone, tint: 'sky' },
  solve: { icon: Search, tint: 'butter' },
  talk: { icon: MessageCircle, tint: 'lilac' },
  treat: { icon: Dumbbell, tint: 'mint' },
  follow: { icon: CalendarDays, tint: 'peach' },
}

export function JourneyPage({ id }: { id: string }) {
  const j = journeyById(id)
  const view = useQuery(journeyApi.get, j ? { id } : 'skip')
  if (j && view === undefined) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12">
        <Skeleton className="h-72 rounded-[2.25rem]" />
        <Skeleton className="mt-6 h-96 rounded-[2.25rem]" />
      </main>
    )
  }
  if (!j || !view) {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-20 text-center">
        <h1 className={cn('text-[32px] leading-tight tracking-tight text-rh-ink', displayFont)}>This patient isn’t ready yet</h1>
        <p className="mt-2 text-[15px] leading-6 text-rh-ink/60">A physiotherapist is still checking the case.</p>
        <Link href={SIMULATIONS_PATH} className={cn(pillInk, 'mt-6 h-12 px-6')}>
          See other patients
        </Link>
      </main>
    )
  }
  return <Steps j={j} view={view} />
}

function Steps({ j, view }: { j: Journey; view: JourneyView }) {
  const reduce = useReducedMotion()
  const steps = journeySteps({ toured: view.toured, solved: view.solved, stage: view.stage, followed: Boolean(view.follow?.done) })
  const done = steps.filter((s) => s.done).length
  const text = stepText(j)
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-4 sm:px-6 sm:pt-10">
      <header className="overflow-hidden rounded-[2.25rem] learn-fixed-dark bg-[rgb(11_19_18)] text-white">
        <div className="relative aspect-[16/10] sm:aspect-[21/9]">
          <Image src={j.cover} alt={j.coverAlt} fill priority sizes="(min-width: 768px) 720px, 100vw" className="object-cover" />
        </div>
        <div className="p-6 sm:p-8">
          <h1 className={cn('flex flex-wrap items-center gap-x-3 text-balance text-[36px] leading-[1.08] tracking-tight sm:text-[50px]', displayFont)}>
            {j.title} <NewTag since={JOURNEY_SINCE} />
          </h1>
          <p className="mt-2 text-[16px] leading-6 text-white/70">{j.line}</p>
          <div className="mt-5 flex gap-1.5" role="img" aria-label={`${done} of ${steps.length} steps done`}>
            {steps.map((s) => (
              <span key={s.id} className={cn('h-2 flex-1 rounded-full', s.done ? 'bg-rh-lime' : s.next ? 'bg-white' : 'bg-white/20')} />
            ))}
          </div>
          {view.team && <p className="mt-4 text-sm text-amber-200">Team preview. Students can’t see this until it’s checked.</p>}
        </div>
      </header>

      {view.result && view.follow?.done && <Finished j={j} view={view} />}

      {!view.signedIn && (
        <div className="mt-6">
          <JoinPrompt signedIn={false} returnTo={journeyPath(j.id)}>
            Join Learn for free to look after {j.first} and keep your progress.
          </JoinPrompt>
        </div>
      )}

      <ol className="mt-8">
        {steps.map((s, i) => {
          const look = LOOK[s.id]
          const last = i === steps.length - 1
          const href = stepHref(j, s.id, view)
          // The exercises and the two weeks belong to the visit, so there's nothing to open before it
          const open = s.id === 'treat' ? view.stage !== null && steps[2].done : s.id === 'follow' ? view.stage === 'done' : true
          return (
            <li key={s.id} className="relative flex gap-4 pb-4 sm:gap-6">
              {!last && <span aria-hidden className={cn('absolute left-6 top-14 w-0.5 -translate-x-1/2 sm:left-7', 'bottom-0', s.done ? 'bg-rh-lime' : 'bg-rh-ink/10')} />}
              <span className={cn('relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full sm:h-14 sm:w-14', s.done ? 'bg-rh-lime text-[rgb(11_19_18)]' : PASTEL[look.tint], !s.done && !s.next && 'opacity-60')}>
                {s.done ? <Check className="h-5 w-5" /> : <look.icon className="h-5 w-5" />}
              </span>
              {s.next ? (
                <motion.div initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 24 }} className={cn('min-w-0 flex-1 rounded-[2rem] p-6 sm:p-8', PASTEL[look.tint])}>
                  <h2 className={cn('text-[30px] leading-[1.1] tracking-tight sm:text-[36px]', displayFont)}>{text[s.id].title}</h2>
                  <p className="mt-2 text-[16px] leading-6 opacity-75">{text[s.id].text}</p>
                  <div className="mt-6">{s.id === 'follow' && open ? <FollowButton j={j} view={view} label={text.follow.go} /> : <Go href={href} label={s.id === 'talk' && view.stage ? `Carry on with ${j.first}` : text[s.id].go} />}</div>
                </motion.div>
              ) : (
                <div className={cn('flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 pb-3 sm:min-h-14', !s.done && !open && 'opacity-60')}>
                  <div className="min-w-0">
                    <h2 className="text-[18px] font-semibold leading-6 text-rh-ink">{text[s.id].title}</h2>
                    {!s.done && <p className="text-[15px] leading-6 text-rh-ink/60">{text[s.id].text}</p>}
                  </div>
                  {s.done && (
                    <Link href={href} className="inline-flex h-11 shrink-0 items-center text-sm font-semibold text-rh-ink/65 underline underline-offset-4 hover:text-rh-ink">
                      {s.id === 'see' || s.id === 'solve' ? 'Again' : 'Look back'}
                    </Link>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </main>
  )
}

const Go = ({ href, label }: { href: string; label: string }) => (
  <Link href={href} className="inline-flex min-h-[3.25rem] items-center gap-2 rounded-full bg-[rgb(11_19_18)] px-7 text-base font-semibold text-[#fff] transition active:scale-95">
    {label} <ArrowRight className="h-4 w-4" />
  </Link>
)

/** The two weeks start when they're first opened. */
function FollowButton({ j, view, label }: { j: Journey; view: JourneyView; label: string }) {
  const start = useMutation(followApi.start)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            if (!view.follow) await start({ attemptId: view.attemptId! })
            router.push(stepHref(j, 'follow', view))
          } catch (err) {
            toast.error(errorText(err, 'That didn’t open. Try again.'))
            setBusy(false)
          }
        }}
        className="inline-flex min-h-[3.25rem] items-center gap-2 rounded-full bg-[rgb(11_19_18)] px-7 text-base font-semibold text-[#fff] transition active:scale-95"
      >
        {view.follow?.waiting ? 'Open the chat' : label} {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
      </button>
      {view.follow?.waiting && <p className="mt-3 text-sm leading-5 opacity-70">You’re waiting for the next message. You can skip the wait inside.</p>}
    </>
  )
}

/** All five done: how the patient did, what went well, what to practise. */
function Finished({ j, view }: { j: Journey; view: JourneyView }) {
  const { strong, weak } = strongAndWeak(view.result!.skills as unknown as Record<string, number | undefined>)
  return (
    <section className="mt-5 rounded-[2.25rem] learn-raise bg-white p-6 shadow-soft sm:p-8">
      <h2 className={cn('text-[32px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>You looked after {j.first} to the end</h2>
      <p className="mt-2 text-[16px] leading-6 text-rh-ink/70">
        The visit scored {view.result!.pct ?? 0}%, and {view.follow?.pct ?? 0}% of your follow-up decisions were the best call.
      </p>
      {strong.length > 0 && (
        <>
          <h3 className="mt-7 text-base font-semibold text-rh-ink">What you did well</h3>
          <ul className="mt-2 space-y-1">
            {strong.map(([k, n]) => (
              <li key={k} className="flex items-center gap-3 text-[16px] leading-7 text-rh-ink/80">
                <Check className="h-4 w-4 shrink-0 text-rh-success-ink" /> <span className="flex-1">{SKILL_WORDS[k].name}</span> <span className="tabular-nums text-rh-ink/55">{n}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {weak.length > 0 && (
        <>
          <h3 className="mt-7 text-base font-semibold text-rh-ink">Practise next</h3>
          <ul className="mt-3 space-y-2.5">
            {weak.map(([k, n]) => (
              <li key={k}>
                <Link href={SKILL_WORDS[k].step === 'solve' ? stepHref(j, 'solve', view) : stepHref(j, 'talk', null)} className={cn('flex items-center gap-4 rounded-3xl px-5 py-4 transition active:scale-[0.99]', PASTEL.butter)}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold leading-6">
                      {SKILL_WORDS[k].name}, {n}%
                    </span>
                    <span className="block text-[15px] leading-6 opacity-75">{SKILL_WORDS[k].practise}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <NextPatient except={j.id} className="mt-7" />
    </section>
  )
}

/** The way in, from Study, Simulations and the 3D body. Hidden when this person can't open it. */
export function JourneyCard({ id, className }: { id: string; className?: string }) {
  const j = journeyById(id)
  const view = useQuery(journeyApi.get, j ? { id } : 'skip')
  if (!j || !view) return null
  const steps = journeySteps({ toured: view.toured, solved: view.solved, stage: view.stage, followed: Boolean(view.follow?.done) })
  const next = steps.find((s) => s.next)
  return (
    <Link href={journeyPath(j.id)} className={cn('group flex flex-col overflow-hidden rounded-[2.25rem] learn-fixed-dark bg-[rgb(11_19_18)] text-white sm:flex-row', className)}>
      <span className="relative block aspect-[16/9] w-full shrink-0 overflow-hidden sm:aspect-auto sm:w-[44%]">
        <Image src={j.cover} alt={j.coverAlt} fill sizes="(min-width: 640px) 340px, 100vw" className="object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start p-6 sm:p-8">
        <span className={cn('text-balance text-[30px] leading-[1.1] tracking-tight sm:text-[36px]', displayFont)}>{j.title}</span>
        <NewTag since={JOURNEY_SINCE} className="mt-2" />
        <span className="mt-2 text-[15px] leading-6 text-white/70">From the injury to the pitch, in five steps.</span>
        <span className="mt-5 flex w-full gap-1.5" aria-hidden>
          {steps.map((s) => (
            <span key={s.id} className={cn('h-1.5 flex-1 rounded-full', s.done ? 'bg-rh-lime' : 'bg-white/20')} />
          ))}
        </span>
        <span className={cn(pillLime, 'mt-6 h-12 px-6')}>
          {!next ? 'See how you did' : steps.some((s) => s.done) ? `Next: ${stepText(j)[next.id].title.toLowerCase().replace(j.first.toLowerCase(), j.first)}` : `Start with ${j.first}`} <ArrowRight className="h-4 w-4" />
        </span>
      </span>
    </Link>
  )
}
