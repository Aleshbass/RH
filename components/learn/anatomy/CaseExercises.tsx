'use client'

/** Solve: the 3D exercises that go with a patient, in the order you'd give them. */

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Play } from '@/components/icons'
import { ExerciseViewer } from '@/components/exercise3d/ExerciseViewer'
import { caseExercises } from '@/lib/learn/caseExercises'
import { useViewerGrant } from '@/lib/exercise3d/useViewerGrant'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'
import { startHref } from '../platform/learnApi'
import { GAMA_SINCE } from '../study/studyApi'
import { doseText, simExercise } from '../sims/consult/simLibrary'

export function CaseExercises({ caseId, signedIn }: { caseId: string; signedIn: boolean }) {
  const requestGrant = useViewerGrant({ kind: 'solve', caseId })
  const list = caseExercises(caseId).flatMap((e) => {
    const entry = simExercise(e.slug)
    const clip = entry?.animation?.clips[0]
    return entry && clip ? [{ ...e, entry, clip }] : []
  })
  const [open, setOpen] = useState<string | null>(null)
  if (!list.length) return null
  const now = list.find((e) => e.slug === open)
  return (
    <section>
      <h3 className="text-[15px] font-semibold text-[#fff]">Exercises to give <NewTag since={GAMA_SINCE} /></h3>
      {now && (
        <div className="mt-3">
          {signedIn ? (
            <ExerciseViewer key={now.clip.id} clipId={now.clip.id} requestGrant={requestGrant} accent="ink" variant="showcase" autoPlay />
          ) : (
            <div className="rounded-3xl bg-[#fff]/10 p-5 text-center">
              <p className="text-base font-semibold text-[#fff]">Join free to watch it in 3D</p>
              <Link href={startHref()} className="mt-3 inline-flex h-12 items-center rounded-full bg-[#00cd0f] px-6 text-[15px] font-semibold text-[rgb(11_19_18)]">
                Join free
              </Link>
            </div>
          )}
        </div>
      )}
      <ol className="mt-3 space-y-2">
        {list.map((e) => (
          <li key={e.slug}>
            <button type="button" aria-pressed={open === e.slug} onClick={() => setOpen(open === e.slug ? null : e.slug)} className={cn('flex w-full items-center gap-3 rounded-3xl p-2 pr-4 text-left transition active:scale-[0.98]', open === e.slug ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : 'bg-[#fff]/10 text-[#fff] hover:bg-[#fff]/15')}>
              <span className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-2xl bg-[#f3ede4]">
                <Image src={e.clip.poster} alt="" fill sizes="72px" unoptimized className="object-cover" />
                <span aria-hidden className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-[rgb(11_19_18)] text-[#fff]">
                  <Play className="h-2.5 w-2.5" />
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-5">{e.entry.name}</span>
                <span className="mt-0.5 block text-sm leading-5 opacity-80">{e.why}</span>
                <span className="mt-0.5 block text-[13px] leading-5 opacity-60">{doseText({ ...e.entry.defaults })}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
