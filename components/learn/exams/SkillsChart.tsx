'use client'

/**
 * The learner's skills (0–100 per clinical skill): exam and revision questions right, and the
 * talking-simulation scores, side by side. One series, so no legend; each bar carries its value and
 * the breakdown in text (that's the table view too). Skills with nothing yet are listed, empty.
 */

import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import type { SkillRow } from './examApi'

export function SkillsChart({ rows, className }: { rows: SkillRow[]; className?: string }) {
  const reduce = useReducedMotion()
  const withData = rows.filter((r) => r.score !== null)
  const weakest = [...withData].sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0]
  return (
    <section className={cn('rounded-3xl border border-rh-ink/[0.07] bg-white p-5', className)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-semibold text-rh-ink">Your skills</h2>
        <span className="text-sm text-rh-ink/50">From exams, revision and simulation cases</span>
      </div>
      {withData.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-rh-ink/55">Take a lesson check or play a talking case and your skills show here.</p>
      ) : (
        <>
          {weakest && (weakest.score ?? 100) < 70 && (
            <p className="mt-2 text-sm leading-6 text-rh-ink/65">
              Work on <span className="font-semibold text-rh-ink">{weakest.label.toLowerCase()}</span> next: it’s your lowest at {weakest.score}%.
            </p>
          )}
          <ul className="mt-4 space-y-3.5" aria-label="Skill scores out of 100">
            {rows.map((r, i) => (
              <li key={r.skill} title={r.score === null ? `${r.label}: no data yet` : `${r.label}: ${r.score} out of 100`}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className={cn('min-w-0 truncate', r.score === null ? 'text-rh-ink/45' : 'text-rh-ink')}>{r.label}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-rh-ink">{r.score === null ? '–' : r.score}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-rh-ink/[0.07]">
                  {r.score !== null && (
                    <motion.div
                      className="h-full rounded-full bg-rh-lime"
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${Math.max(2, r.score)}%` }}
                      transition={{ duration: 0.7, delay: Math.min(i, 8) * 0.04, ease: [0.22, 1, 0.36, 1] }}
                    />
                  )}
                </div>
                {r.score !== null && (
                  <p className="mt-1 text-xs text-rh-ink/45">
                    {[
                      r.quiz !== null ? `Questions ${r.quiz}% (${r.questions})` : null,
                      r.sim !== null ? `Cases ${r.sim}% (${r.cases})` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
