'use client'

/**
 * Rehabify Learn home (learn.physioaroundme.com). Mary 2026-11-17: Learn is an e-learning
 * COMMUNITY, half community and half courses. Signed-in members get LearnDashboard (community
 * first, no hero pictures). Visitors (owner 2027-01-01) get one story, short enough for a phone:
 * study your notes, treat a patient, then courses, the community and what it costs.
 */

import { useEffect, useState, type ComponentType, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '@clerk/nextjs'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Award, CalendarDays, Layers, Plus, Radio, Stethoscope, Upload } from '@/components/icons'
import { FREE_EXAMPLE } from '@/lib/learn/plans'
import { cn } from '@/lib/utils'
import { displayFont, fieldClass, naira, pillInk, pillLime, pillOutline, usePublicCohort, PROGRAM, type PublicCohort } from '../shared'
import { CourseCard, CourseCardSkeleton, CoverImage, programItem, useCatalog, type CatalogItem } from './catalog'
import { useLearnerIdentity } from './identity'
import { learnPath, MSK_PROGRAM_PATH, START_PATH } from './learnApi'
import { LearnTogether } from '../social/LearnTogether'
import { PlansBand } from '../plans/PlansBand'
import { PASTEL, type Pastel } from '../study/play'
import { StudyBand } from '../study/StudyBand'
import { STUDY_PATH } from '../study/studyApi'
import { SimsHomeBand } from '../sims/SimsHomeBand'
import { LearnDashboard } from './LearnDashboard'

function FadeUp({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay }}
    >
      {children}
    </motion.div>
  )
}

function SectionTitle({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <h2 className={cn('text-[30px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>{title}</h2>
        {sub && <p className="mt-3 text-[16px] leading-relaxed text-rh-ink/60">{sub}</p>}
      </div>
      {action}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Hero
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Hero
// ─────────────────────────────────────────────────────────────────────────────

/** Says what Learn is in one look. Nothing fades in here, so it's there before the scripts are. */
function Hero() {
  return (
    <section className="bg-learn-page px-4 pb-2 pt-10 sm:px-6 sm:pt-16">
      <div className="mx-auto max-w-4xl text-center">
        <p className="mx-auto mb-4 max-w-sm text-balance text-[17px] font-semibold leading-6 text-rh-ink sm:max-w-none sm:text-lg">Rehabify Learn is the study app for physiotherapy students and physios.</p>
        <h1 className={cn('mx-auto max-w-3xl text-[9.4vw] leading-[1.05] tracking-tight text-rh-ink sm:text-[60px] lg:text-[68px]', displayFont)}>
          <span className="block">Study physiotherapy.</span> Then{' '}
          <span className="relative inline-block">
            treat the patient
            <span aria-hidden className="absolute -bottom-1 left-0 h-[0.1em] w-full rounded-full bg-rh-lime" />
          </span>
          .
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-rh-ink/65">Turn your lecture notes into flashcards, tests and a podcast. Then practise on patients who answer you back.</p>
        <div className="mx-auto mt-7 flex max-w-sm flex-col justify-center gap-2.5 sm:max-w-none sm:flex-row">
          <Link href={START_PATH} className={cn(pillLime, 'h-14 px-8 text-base')}>
            Start studying free <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href={STUDY_PATH} className={cn(pillOutline, 'h-14 px-8 text-base')}>
            Try an example
          </Link>
        </div>
        <p className="mt-4 text-[15px] text-rh-ink/65">Free to start. No card needed.</p>
      </div>
    </section>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// How it works
// ─────────────────────────────────────────────────────────────────────────────

const STEPS: { icon: ComponentType<{ className?: string }>; tone: Pastel; title: string; body: string }[] = [
  { icon: Upload, tone: 'sky', title: 'Add your notes', body: 'Slides, a photo, or a recording of the class.' },
  { icon: Layers, tone: 'butter', title: 'Study them', body: 'Cards, tests and a podcast, with a tutor when you’re stuck.' },
  { icon: Stethoscope, tone: 'mint', title: 'Treat a patient', body: 'Ask, examine, decide, then choose their exercises.' },
]

function HowItWorks() {
  return (
    <section className="bg-learn-page px-4 py-14 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-7xl">
        <SectionTitle title="From lecture to patient" />
        <ol className="mt-8 grid gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className={cn('flex items-center gap-4 rounded-[2rem] p-5 md:flex-col md:items-start md:gap-14 md:p-7', PASTEL[s.tone])}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#fff]">
                <s.icon className="h-5 w-5" />
              </span>
              <div>
                <h3 className={cn('text-[22px] leading-7 tracking-tight md:text-[30px] md:leading-9', displayFont)}>
                  {i + 1}. {s.title}
                </h3>
                <p className="mt-1 text-[15px] leading-6 opacity-70 md:text-base">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Courses
// ─────────────────────────────────────────────────────────────────────────────

function MoreComingTile() {
  const identity = useLearnerIdentity()
  return (
    <div className="flex aspect-auto flex-col justify-between rounded-[1.25rem] bg-rh-cream p-6 sm:min-h-[16rem]">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-rh-ink">
        <Plus className="h-5 w-5" />
      </span>
      <div className="mt-8">
        <p className={cn('text-xl leading-snug tracking-tight text-rh-ink', displayFont)}>More courses are on the way</p>
        <p className="mt-1.5 text-sm text-rh-ink/60">
          {identity?.signedIn ? 'New courses show up here first.' : 'Join free and new courses show up in your account first.'}
        </p>
        {identity && !identity.signedIn && (
          <Link href={START_PATH} className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-rh-ink hover:underline">
            Join for free <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </div>
  )
}

function CourseRow({ items }: { items: CatalogItem[] | undefined }) {
  const shown = items?.slice(0, 8)
  return (
    <section className="bg-learn-page px-4 py-14 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-7xl">
        <FadeUp>
          <SectionTitle
            title="Courses with certificates"
            sub="Join a live program with other physios, or watch a video course at your own pace."
            action={
              <Link href={learnPath('/courses')} className={cn(pillOutline, 'self-start sm:self-auto')}>
                All courses <ArrowRight className="h-4 w-4" />
              </Link>
            }
          />
        </FadeUp>
        <div className="-mx-4 mt-8 flex snap-x gap-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-x-5 sm:gap-y-9 sm:px-0 lg:grid-cols-4 [&>*]:w-[78vw] [&>*]:shrink-0 [&>*]:snap-center sm:[&>*]:w-auto">
          {shown === undefined
            ? [0, 1, 2, 3].map((i) => <CourseCardSkeleton key={i} />)
            : shown.map((item, i) => (
                <FadeUp key={item.key} delay={Math.min(i, 4) * 0.05}>
                  <CourseCard item={item} priority={i < 2} />
                </FadeUp>
              ))}
          {shown !== undefined && shown.length < 4 && (
            <FadeUp delay={0.1}>
              <MoreComingTile />
            </FadeUp>
          )}
        </div>
      </div>
    </section>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Featured live program
// ─────────────────────────────────────────────────────────────────────────────

function FeaturedProgram({ cohort }: { cohort: PublicCohort | null | undefined }) {
  if (cohort === undefined) return null
  const item = programItem(cohort)
  const open = Boolean(cohort?.isOpen)
  const facts: { icon: ComponentType<{ className?: string }>; label: string }[] = [
    { icon: CalendarDays, label: cohort?.dateRange ?? 'Next cohort dates coming soon' },
    { icon: Radio, label: cohort?.liveSessions ? `Live ${cohort.liveSessions}` : 'Weekly live sessions' },
    { icon: Award, label: 'Final assessment and certificate' },
  ]
  return (
    <section className="bg-rh-ink px-4 py-16 text-white sm:px-6 lg:py-24">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-16">
        <FadeUp>
          <Link href={MSK_PROGRAM_PATH} className="group relative block aspect-[16/11] overflow-hidden rounded-[2rem]">
            <CoverImage
              cover={item.cover}
              sizes="(min-width: 1024px) 640px, 100vw"
              className="transition duration-700 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            />
            <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-rh-lime px-3 py-1.5 text-xs font-bold text-rh-ink">
              <Radio className="h-3.5 w-3.5" /> Live program
            </span>
          </Link>
        </FadeUp>
        <FadeUp delay={0.08}>
          <p className="text-sm font-semibold text-rh-lime">{open ? `${cohort?.cohortLabel} · registration open` : 'Featured program'}</p>
          <h2 className={cn('mt-3 text-[34px] leading-[1.05] tracking-tight sm:text-[48px]', displayFont)}>{PROGRAM.shortTitle}</h2>
          <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-white/70">{PROGRAM.summary}</p>
          <ul className="mt-7 space-y-3">
            {facts.map((f) => (
              <li key={f.label} className="flex items-center gap-3 text-[15px] text-white/85">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-rh-lime">
                  <f.icon className="h-4 w-4" />
                </span>
                {f.label}
              </li>
            ))}
          </ul>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href={MSK_PROGRAM_PATH} className={cn(pillLime, 'h-12 px-7 text-[15px]')}>
              {open ? 'View program and register' : 'View program'} <ArrowRight className="h-4 w-4" />
            </Link>
            {open && cohort && (
              <span className="text-sm text-white/60">
                From {naira(Math.min(cohort.prices.rehabify, cohort.prices.external))}
                {cohort.deadlineLabel ? ` · register by ${cohort.deadlineLabel}` : ''}
              </span>
            )}
          </div>
        </FadeUp>
      </div>
    </section>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// How it works, team, certificates, questions
// ─────────────────────────────────────────────────────────────────────────────

function VerifyForm() {
  const router = useRouter()
  const [code, setCode] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const clean = code.trim().toUpperCase()
    if (clean) router.push(learnPath(`/verify/${encodeURIComponent(clean)}`))
  }
  return (
    <form onSubmit={submit} className="mt-5 flex gap-2">
      <label htmlFor="learn-verify-code" className="sr-only">
        Certificate code
      </label>
      <input
        id="learn-verify-code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="RHL-XXXX-XXXX"
        autoCapitalize="characters"
        className={cn(fieldClass, 'rounded-full px-5 uppercase placeholder:normal-case')}
      />
      <button type="submit" className={cn(pillInk, 'h-12 shrink-0')}>
        Check
      </button>
    </form>
  )
}

function Team() {
  return (
    <section className="bg-learn-page px-4 pb-16 sm:px-6 lg:pb-24">
      <FadeUp className="mx-auto grid max-w-7xl gap-8 border-t border-rh-ink/[0.08] pt-12 lg:grid-cols-[1.2fr_0.8fr] lg:items-end lg:gap-16 lg:pt-16">
        <div>
          <h2 className={cn('text-[30px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>Built by clinicians who treat patients</h2>
          <p className="mt-4 max-w-xl text-[16px] leading-relaxed text-rh-ink/65">
            Courses come from the Rehabify clinical team: practical, case-based and about the patients you see every week.
          </p>
          <div className="mt-7 flex items-center gap-3">
            <span className="h-10 w-1 rounded-full bg-rh-lime" />
            <div>
              <p className="font-semibold text-rh-ink">Mary Akinwola</p>
              <p className="text-sm text-rh-ink/60">BPT, MSc (Oxford) · Rehabify</p>
            </div>
          </div>
        </div>
        <div className="rounded-[1.75rem] border border-rh-ink/10 p-6 sm:p-7">
          <p className={cn('text-xl tracking-tight text-rh-ink', displayFont)}>Check a certificate</p>
          <p className="mt-2 text-[15px] leading-6 text-rh-ink/60">Employers can check any Learn certificate with the code printed on it.</p>
          <VerifyForm />
        </div>
      </FadeUp>
    </section>
  )
}

const FAQ = [
  {
    q: 'Who is Rehabify Learn for?',
    a: 'Physiotherapy students, physiotherapists and clinic teams. Students study their own notes and practise on patients; physios take courses and try harder cases.',
  },
  {
    q: 'What’s free?',
    a: `${FREE_EXAMPLE}, the patient simulations, the community and some courses. Going over what you’ve made never runs out.`,
  },
  {
    q: 'Do I need a Rehabify account?',
    a: 'Joining is free and one login covers every course. If you already use Rehabify as a physio or clinic, sign in with that account and your tag and member prices come with it.',
  },
  {
    q: "I'm a physio student. Can I join?",
    a: "Yes. Tell us you're a student when you join. When you qualify, you can join Rehabify as a physiotherapist with the same login.",
  },
  { q: 'How do I pay?', a: 'Card, bank transfer or USSD through Paystack. You can also send a parent a link to pay for your study plan.' },
  { q: 'Can I use it on my phone?', a: 'Yes. Everything works on phones and computers, and your place is saved.' },
  { q: 'Can I teach a course here?', a: 'Yes, if you’re a physiotherapist. Email us and tell us what you’d cover.' },
  { q: 'Are the certificates accredited?', a: PROGRAM.certificationNote },
]

function Questions() {
  return (
    <section className="bg-learn-page px-4 py-16 sm:px-6 lg:py-24">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
        <FadeUp>
          <SectionTitle title="Questions" />
          <a href="mailto:support@physioaroundme.com?subject=Rehabify%20Learn" className="mt-5 inline-flex text-sm font-semibold text-rh-ink underline-offset-4 hover:underline">
            support@physioaroundme.com
          </a>
        </FadeUp>
        <FadeUp className="divide-y divide-rh-ink/[0.08] border-y border-rh-ink/[0.08]">
          {FAQ.map((item) => (
            <details key={item.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left text-[17px] font-semibold text-rh-ink [&::-webkit-details-marker]:hidden">
                {item.q}
                <Plus className="h-4 w-4 shrink-0 transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <p className="mt-3 pr-10 text-[15px] leading-7 text-rh-ink/65">{item.a}</p>
            </details>
          ))}
        </FadeUp>
      </div>
    </section>
  )
}

function FinalCta() {
  const identity = useLearnerIdentity()
  const signedIn = Boolean(identity?.signedIn)
  return (
    <section className="bg-learn-page px-4 pb-20 sm:px-6 lg:pb-24">
      <FadeUp className="mx-auto max-w-7xl">
        <div className="relative overflow-hidden rounded-[2rem] bg-rh-ink px-6 py-12 text-white sm:rounded-[2.5rem] sm:px-12 sm:py-16 lg:px-16">
          <div aria-hidden className="absolute -bottom-14 -right-10 hidden h-56 w-56 rounded-[3rem] bg-rh-lime sm:block" />
          <div aria-hidden className="absolute -bottom-24 right-40 hidden h-40 w-40 rounded-[2.5rem] bg-white/[0.06] sm:block" />
          <div className="relative max-w-2xl">
            <h2 className={cn('text-[32px] leading-[1.08] tracking-tight sm:text-[48px]', displayFont)}>Your next patient will notice.</h2>
            <p className="mt-4 text-lg leading-relaxed text-white/70">Bring one lecture. See what you can do with it tonight.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={signedIn ? learnPath('/courses') : START_PATH} className={cn(pillLime, 'h-12 px-7 text-[15px]')}>
                {signedIn ? 'Browse courses' : 'Start studying free'} <ArrowRight className="h-4 w-4" />
              </Link>
              {!signedIn && (
                <Link href={learnPath('/courses')} className="inline-flex h-12 items-center justify-center rounded-full border border-white/25 px-7 text-[15px] font-semibold text-white transition hover:bg-white/10">
                  Browse courses
                </Link>
              )}
            </div>
          </div>
        </div>
      </FadeUp>
    </section>
  )
}

/**
 * Signed in or not, as early as we can tell: the Learn identity when it's in, else Clerk, else a
 * hint from Clerk's session cookie on the first client frame (so members don't see the visitor
 * page flash). The server renders the visitor page, which is what search engines read.
 */
function useSignedIn(): boolean {
  const identity = useLearnerIdentity()
  const { isLoaded, isSignedIn } = useAuth()
  const [hint, setHint] = useState(false)
  useEffect(() => {
    setHint(/(?:^|;\s*)__client_uat(?:_[^=]+)?=([1-9]\d*)/.test(document.cookie))
  }, [])
  if (identity) return identity.signedIn
  if (isLoaded) return Boolean(isSignedIn)
  return hint
}

function VisitorHome({ initialCohort }: { initialCohort?: PublicCohort | null }) {
  const cohort = usePublicCohort(initialCohort)
  const items = useCatalog(initialCohort)
  return (
    <>
      <Hero />
      <StudyBand />
      <SimsHomeBand />
      <HowItWorks />
      <CourseRow items={items} />
      {/* Given its own section only while people can register; otherwise it's the first course above */}
      {cohort?.isOpen && <FeaturedProgram cohort={cohort} />}
      <LearnTogether />
      <PlansBand />
      <Team />
      <Questions />
      <FinalCta />
    </>
  )
}

export function LearnHome({ initialCohort }: { initialCohort?: PublicCohort | null }) {
  const signedIn = useSignedIn()
  return signedIn ? <LearnDashboard initialCohort={initialCohort} /> : <VisitorHome initialCohort={initialCohort} />
}
