'use client'

/** On /progress: revision due, the skills chart, certificates and recent exams. */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { ArrowRight, Award, Repeat } from '@/components/icons'
import { cn } from '@/lib/utils'
import { learnPath } from '../platform/learnApi'
import { relativeTime } from '../social/socialApi'
import { examApi, examPath, REVISE_PATH } from './examApi'
import { SkillsChart } from './SkillsChart'
import { MyPacks } from '../schools/MyPacks'

export function ProgressExams() {
  const revision = useQuery(examApi.revision, {})
  const skills = useQuery(examApi.skills, {})
  const certificates = useQuery(examApi.myCertificates, {})
  const attempts = useQuery(examApi.myAttempts, {})
  const recent = (attempts ?? []).filter((a) => a.kind !== 'lesson').slice(0, 6)

  return (
    <>
      {revision && (revision.due > 0 || revision.waiting > 0 || revision.learnt > 0) && (
        <Link
          href={REVISE_PATH}
          className="mt-8 flex items-center gap-4 rounded-3xl bg-rh-ink p-5 text-white transition hover:bg-black"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-rh-lime">
            <Repeat className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{revision.due > 0 ? `${revision.due} to revise today` : 'Revision is up to date'}</span>
            <span className="block text-sm text-white/60">{revision.learnt} learnt for good · questions you miss come back here</span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-white/60" />
        </Link>
      )}

      <MyPacks className="mt-8" />

      {skills && skills.some((s) => s.score !== null) && <SkillsChart rows={skills} className="mt-8" />}

      {((certificates?.length ?? 0) > 0 || recent.length > 0) && (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="min-w-0 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
            <h2 className="text-lg font-semibold text-rh-ink">Certificates</h2>
            {!certificates?.length ? (
              <p className="mt-3 text-sm text-rh-ink/55">Pass a course’s final exam to earn its certificate.</p>
            ) : (
              <ul className="mt-3 divide-y divide-rh-ink/[0.06]">
                {certificates.map((c) => (
                  <li key={c.code}>
                    <Link href={learnPath(`/verify/${c.code}`)} className="flex items-center gap-3 py-3">
                      <Award className="h-4 w-4 shrink-0 text-rh-ink/60" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-rh-ink">{c.title}</span>
                        <span className="block text-xs text-rh-ink/45">
                          {c.code} · {c.scorePct}%
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="min-w-0 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
            <h2 className="text-lg font-semibold text-rh-ink">Exams</h2>
            {recent.length === 0 ? (
              <p className="mt-3 text-sm text-rh-ink/55">Your final exams and exam packs show here.</p>
            ) : (
              <ul className="mt-3 divide-y divide-rh-ink/[0.06]">
                {recent.map((a) => (
                  <li key={a.id}>
                    <Link href={examPath(a.id)} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-rh-ink">{a.title}</span>
                        <span className="block text-xs text-rh-ink/45">{relativeTime(a.at)}</span>
                      </span>
                      <span className={cn('shrink-0 text-xs font-semibold', a.passed ? 'text-rh-success-ink' : 'text-rh-ink/55')}>
                        {a.passed ? 'Passed' : 'Not passed'} · {a.scorePct}%
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  )
}
