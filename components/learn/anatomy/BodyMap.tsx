'use client'

/**
 * /anatomy before an area is chosen: one body, muscles on one half and bones on the other. Tap a part
 * of it, or its name, to open that area in 3D. The pictures are drawn from the 3D models themselves
 * (public/learn/body), all in the same frame so each green one sits exactly over the body.
 */

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useReducedMotion } from 'framer-motion'
import { ArrowLeft, ChevronRight, Info } from '@/components/icons'
import { ANATOMY_AREAS, areasOf, EXTRA_ON, STRUCTURES, type AnatomyArea } from '@/lib/learn/anatomy'
import { cn } from '@/lib/utils'
import { casesIn } from '@/lib/learn/bodyCases'
import { displayFont } from '../shared'
import { ANATOMY_PATH, STUDY_PATH, type AnatomyState } from '../study/studyApi'

/** Where to tap on the body, in percent of the picture: left, top, width, height. Top of the body first. */
const SPOTS: Record<AnatomyArea, [number, number, number, number][]> = {
  head: [[36, 0, 32, 15]],
  shoulder: [[16, 16, 22, 21], [66, 16, 22, 21]],
  spine: [[38, 16, 28, 34]],
  arm: [[0, 37, 24, 21], [76, 37, 24, 21]],
  leg: [[24, 50, 52, 50]],
}
const ORDER: AnatomyArea[] = ['head', 'shoulder', 'spine', 'arm', 'leg']

export function BodyMap({ state, onAbout }: { state: AnatomyState; onAbout: () => void }) {
  const [lit, setLit] = useState<AnatomyArea | null>(null)
  const reduce = useReducedMotion()
  // Each area lights up once on the way in, to show the body can be tapped
  useEffect(() => {
    if (reduce) return
    const timers = [...ORDER, null].map((id, i) => window.setTimeout(() => setLit((now) => (now === (ORDER[i - 1] ?? null) ? id : now)), 500 + i * 320))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [reduce])
  const areas = ORDER.map((id) => {
    const parts = STRUCTURES.filter((s) => (EXTRA_ON || s.pack === 'base') && areasOf(s).includes(id))
    const live = state.areas.includes(id)
    return {
      ...ANATOMY_AREAS.find((a) => a.id === id)!,
      total: parts.length,
      known: parts.filter((s) => state.known[s.id] === 'mastered' || state.known[s.id] === 'familiar').length,
      live,
      patients: state.team || state.cases?.includes(id) ? casesIn(id).length : 0,
      open: live || state.team,
    }
  })
  const light = (id: AnatomyArea) => ({ onPointerEnter: () => setLit(id), onPointerDown: () => setLit(id), onPointerLeave: () => setLit(null), onFocus: () => setLit(id), onBlur: () => setLit(null) })
  const path = (id: AnatomyArea) => `${ANATOMY_PATH}?area=${id}`
  return (
    <main className="fixed inset-0 z-40 flex flex-col overflow-y-auto learn-fixed-dark bg-[rgb(11_19_18)] text-white">
      <div className="flex shrink-0 items-center justify-between px-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <Link href={STUDY_PATH} aria-label="Back to Study" className="flex h-11 w-11 items-center justify-center rounded-full bg-[rgb(38_46_45)] hover:bg-[rgb(52_60_59)]">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <button type="button" onClick={onAbout} aria-label="About this model" className="flex h-11 w-11 items-center justify-center rounded-full bg-[rgb(38_46_45)] hover:bg-[rgb(52_60_59)]">
          <Info className="h-4 w-4" />
        </button>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 items-stretch gap-3 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:gap-14 sm:px-8">
        <div className="relative my-auto aspect-[2/5] max-h-[calc(100dvh-6rem)] w-[50%] max-w-[22rem] shrink-0 sm:w-auto sm:flex-1">
          <Image src="/learn/body/all.webp" alt="A body seen from the front: muscles on one half, bones on the other" fill priority sizes="(min-width: 640px) 352px, 50vw" className="object-contain" />
          {ORDER.map((id) => (
            <Image key={id} src={`/learn/body/${id}.webp`} alt="" fill sizes="(min-width: 640px) 352px, 50vw" className={cn('object-contain transition-opacity duration-300', lit === id ? 'opacity-100' : 'opacity-0')} />
          ))}
          {areas.flatMap((a) =>
            a.open
              ? SPOTS[a.id].map(([left, top, width, height]) => (
                  // The names beside the body are the same links, so these stay out of the tab order
                  <Link key={`${a.id}${left}`} href={path(a.id)} tabIndex={-1} aria-hidden className="absolute" style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }} {...light(a.id)} />
                ))
              : []
          )}
        </div>
        <div className="my-auto min-w-0 flex-1 py-3">
          <h1 className={cn('text-balance text-[30px] leading-[2.1rem] tracking-tight sm:text-[46px] sm:leading-[3.1rem]', displayFont)}>Where do you want to start?</h1>
          <ul className="mt-5 space-y-2 sm:mt-7">
            {areas.map((a) => {
              const inside = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-5 sm:text-lg">{a.label}</span>
                    <span className="mt-0.5 block text-[13px] leading-4 text-white/60">{!a.open ? 'Being checked' : !a.live ? `${a.total} parts, team only` : a.known > 0 ? `You know ${a.known} of ${a.total}` : `${a.total} parts`}</span>
                    {a.patients > 0 && <span className="block text-[13px] leading-4 text-[#cff5cc]">{a.patients} patients to solve</span>}
                  </span>
                  {a.open && <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />}
                </>
              )
              const row = 'flex min-h-[4.25rem] items-center gap-2 rounded-3xl px-4 py-3 transition-colors'
              return (
                <li key={a.id}>
                  {a.open ? (
                    <Link href={path(a.id)} className={cn(row, lit === a.id ? 'bg-white/20' : 'bg-white/[0.08]')} {...light(a.id)}>
                      {inside}
                    </Link>
                  ) : (
                    <div className={cn(row, 'border border-white/10 text-white/60')}>{inside}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </main>
  )
}
