'use client'

/**
 * Shared pieces that make a "talk to the patient" visit easy to follow (owner 2026-11-29: "really
 * good and understandable"): where you are in the visit (step bar), what to do at each step (an
 * intro card when a step starts), and how the patient feels about you (trust meter).
 */

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, ClipboardList, Dumbbell, FileText, Frown, Gauge, Meh, MessageCircle, Smile, Stethoscope } from '@/components/icons'
import { cn } from '@/lib/utils'
import { displayFont } from '../../shared'

export type VisitStage = 'history' | 'case' | 'explain' | 'programme' | 'outcomes' | 'note'

type StepMeta = { stage: VisitStage; label: string; icon: typeof MessageCircle }

export function visitSteps(hasProgramme: boolean, hasOutcomes = false): StepMeta[] {
  return [
    { stage: 'history', label: 'Talk', icon: MessageCircle },
    { stage: 'case', label: 'Examine', icon: Stethoscope },
    { stage: 'explain', label: 'Explain', icon: ClipboardList },
    ...(hasProgramme ? [{ stage: 'programme' as const, label: 'Exercises', icon: Dumbbell }] : []),
    ...(hasOutcomes ? [{ stage: 'outcomes' as const, label: 'Measure', icon: Gauge }] : []),
    { stage: 'note', label: 'Note', icon: FileText },
  ]
}

/** Where you are in the visit: done steps ticked, the current one highlighted. */
export function VisitStepBar({
  stage,
  hasProgramme,
  hasOutcomes = false,
  className,
}: {
  stage: VisitStage
  hasProgramme: boolean
  hasOutcomes?: boolean
  className?: string
}) {
  const steps = visitSteps(hasProgramme, hasOutcomes)
  const at = steps.findIndex((s) => s.stage === stage)
  return (
    <ol className={cn('learn-fixed-dark flex shrink-0 items-center gap-1 bg-[rgb(8_16_15)] px-3 pb-2.5 text-white', className)} aria-label="Steps of the visit">
      {steps.map((s, i) => {
        const done = i < at
        const now = i === at
        return (
          <li key={s.stage} className="flex min-w-0 flex-1 items-center gap-1" aria-current={now ? 'step' : undefined}>
            <span
              className={cn(
                'flex h-6 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-1.5 text-[10.5px] font-bold transition-colors',
                now ? 'bg-rh-lime text-[#0b1312]' : done ? 'bg-white/15 text-white' : 'bg-white/[0.06] text-white/40'
              )}
            >
              <s.icon className="h-3 w-3 shrink-0" />
              {/* Narrow phones: only the current step is spelled out (the others keep their icon) */}
              <span className={cn('truncate', !now && 'sr-only min-[420px]:not-sr-only')}>{s.label}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const INTRO: Record<VisitStage, (who: { first: string; him: string; his: string; relative?: string | null }) => { title: string; body: string; tips: string[] }> = {
  history: ({ first, him }) => ({
    title: `Talk to ${first}`,
    body: `Take the history in your own words. ${first} answers like a real patient, and notices how you talk to ${him}.`,
    tips: ['Introduce yourself and start with an open question', 'Plain words: no medical jargon', `Listen for what worries ${him}`, 'Stuck? Tap Hint (it costs a little)'],
  }),
  case: ({ first, him }) => ({
    title: `Examine ${first}`,
    body: `Choose the tests you'd do, then decide on a plan. Every test takes time, and some choices aren't safe for ${him}.`,
    tips: ['Test what the history points to', 'Watch for red flags', 'Finish the examination when you have enough'],
  }),
  explain: ({ first, him, his, relative }) => ({
    title: relative ? `Explain to ${relative}` : `Explain your plan to ${first}`,
    body: relative
      ? `${first} has gone to hospital. Tell ${relative} what happened and what happens next, and answer the questions honestly.`
      : `Tell ${first} what's wrong and what happens next, in words ${him === 'her' ? 'she' : 'he'} understands. Answer ${his} questions honestly.`,
    tips: ['What it is, in plain words', 'What happens next, and when to come back sooner', 'Check they understood'],
  }),
  programme: ({ first }) => ({
    title: `Build ${first}'s exercises`,
    body: 'Pick from the Rehabify exercise library and set the dose, as you would for a real patient.',
    tips: ['Think about the stage of healing', 'A few exercises they will actually do', 'Set sets, reps and how often'],
  }),
  outcomes: ({ first }) => ({
    title: 'Choose your outcome measures',
    body: `Pick the measures you'd use to track ${first}'s progress, or decide today isn't the day for them.`,
    tips: ['Fits the body part and the goal', 'One that will show change', 'Only what you will really use'],
  }),
  note: () => ({
    title: 'Write your note',
    body: 'Write the SOAP note in the Rehabify note editor, the same one physios use.',
    tips: ['Only what you asked and examined', 'Your assessment and your plan', 'An outcome measure if you took one'],
  }),
}

/** The card that opens each step: what to do here, in a few words. */
export function StageIntro({
  stage,
  step,
  of,
  first,
  sex,
  relative,
  onStart,
}: {
  stage: VisitStage | null
  step: number
  of: number
  first: string
  sex: 'M' | 'F'
  relative?: string | null
  onStart: () => void
}) {
  const reduce = useReducedMotion()
  const meta = stage ? INTRO[stage]({ first, him: sex === 'F' ? 'her' : 'him', his: sex === 'F' ? 'her' : 'his', relative }) : null
  return (
    <AnimatePresence>
      {meta && (
        <motion.div
          key={stage}
          className="fixed inset-0 z-[90] flex items-end justify-center bg-[rgb(3_8_7/0.72)] p-3 backdrop-blur-[2px] sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onStart}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={meta.title}
            className="w-full max-w-md rounded-[28px] bg-white p-5 text-rh-ink shadow-2xl"
            initial={reduce ? false : { y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduce ? undefined : { y: 20, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rh-ink/45">
              Step {step} of {of}
            </p>
            <p className={cn('mt-1 text-[26px] leading-tight tracking-tight', displayFont)}>{meta.title}</p>
            <p className="mt-2 text-[14.5px] leading-6 text-rh-ink/70">{meta.body}</p>
            <ul className="mt-4 space-y-2">
              {meta.tips.map((t) => (
                <li key={t} className="flex items-start gap-2.5 text-[14px] leading-5 text-rh-ink/80">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00cd0f]" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={onStart}
              autoFocus
              className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-rh-ink text-[15px] font-bold text-white transition active:scale-[0.98]"
            >
              Start <ArrowRight className="h-4 w-4" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export type Mood = 'at-ease' | 'okay' | 'uneasy' | 'upset'

const MOOD: Record<Mood, { label: string; level: number; icon: typeof Smile; fill: string }> = {
  upset: { label: 'Frustrated', level: 1, icon: Frown, fill: 'bg-rose-500' },
  uneasy: { label: 'Uneasy', level: 2, icon: Meh, fill: 'bg-amber-300' },
  okay: { label: 'Okay', level: 3, icon: Meh, fill: 'bg-white' },
  'at-ease': { label: 'Trusts you', level: 4, icon: Smile, fill: 'bg-rh-lime' },
}

/** How the patient feels about you: a face, a word and a four-step meter. Never the number. */
export function TrustMeter({ mood, who }: { mood: Mood; who: string }) {
  const m = MOOD[mood]
  return (
    <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1" title={`How ${who} feels about you`} aria-label={`${who} feels: ${m.label}`} aria-live="polite">
      <m.icon className="h-3.5 w-3.5 text-white" />
      <span className="text-[11px] font-bold text-white">{m.label}</span>
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={cn('w-[3px] rounded-full transition-all duration-500', n <= m.level ? m.fill : 'bg-white/20')} style={{ height: 4 + n * 2 }} />
        ))}
      </span>
    </span>
  )
}
