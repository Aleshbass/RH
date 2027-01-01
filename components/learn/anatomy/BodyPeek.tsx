'use client'

/**
 * One part of the 3D body, lit up, for study sets and calls with Gama. Shows only in areas a physio
 * has checked and opened to students (the team sees them all).
 */

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useQuery } from 'convex/react'
import { X } from '@/components/icons'
import { ANATOMY_AREAS, CHECKED_AREAS, CHECKING, ANATOMY_CREDIT, areasOf, inRegion, STRUCTURES, structureById, type AnatomyArea, type Structure } from '@/lib/learn/anatomy'
import { bodyParts, inAreas } from '@/lib/learn/talk'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'
import { PASTEL, tick, type Pastel } from '../study/play'
import { GAMA_SINCE, studyApi } from '../study/studyApi'
import type { AnatomyView, Tone } from './AnatomyStage'

const AnatomyStage = dynamic(() => import('./AnatomyStage'), { ssr: false })

/** The side a part is best seen from. */
function viewOf(s: Structure): AnatomyView {
  const n = s.name.toLowerCase()
  if (/plantar|sole/.test(n)) return 'sole'
  if (/medial|deltoid|saphenous|gracilis|adductor/.test(n)) return 'inner'
  if (/lateral|fibul|peroneal|iliotibial/.test(n)) return 'outer'
  if (/posterior|glute|hamstring|achilles|gastrocnemius|soleus|semi(tendin|membran)|biceps femoris|piriformis|sciatic|infraspinatus|supraspinatus|teres|trapezius|latissimus|rhomboid|multifid|erector|scapula|popliteus|triceps/.test(n)) return 'back'
  return 'front'
}

export function useOpenAreas(): AnatomyArea[] {
  const state = useQuery(studyApi.anatomy, {})
  return useMemo(() => (!state ? [] : state.team ? ANATOMY_AREAS.map((a) => a.id) : state.areas), [state])
}

const Credit = ({ c, name }: { c: (typeof ANATOMY_CREDIT)[keyof typeof ANATOMY_CREDIT]; name: string }) => (
  <a href={c.source} target="_blank" rel="noreferrer" title={c.text} className="underline underline-offset-2">
    {name}
  </a>
)

/** The model itself. Fills its box. */
export function BodyPeek({ id, areas, onClose, className }: { id: string; areas: readonly AnatomyArea[]; onClose?: () => void; className?: string }) {
  const s = structureById(id)
  const area = s ? areasOf(s).find((a) => areas.includes(a)) : undefined
  const tones = useMemo(() => {
    const out: Record<string, Tone> = {}
    if (!s) return out
    for (const x of STRUCTURES) {
      if (x.id === s.id) out[x.id] = 'on'
      // What lies over it steps aside; bones stay, to show where it sits
      else if (x.kind === 'bone') out[x.id] = inRegion(x, s.region) ? 'normal' : 'faded'
      else if (s.kind === 'muscle' && x.kind === 'muscle' && inRegion(x, s.region)) out[x.id] = 'faded'
      else if (s.kind !== 'muscle' && s.kind !== 'bone' && x.kind === s.kind && inRegion(x, s.region)) out[x.id] = 'normal'
      else out[x.id] = 'hidden'
    }
    return out
  }, [s])
  if (!s || !area) return null
  return (
    <div className={cn('relative overflow-hidden rounded-[1.75rem] learn-fixed-dark bg-[rgb(11_19_18)] text-[#fff]', className)}>
      <AnatomyStage area={area} tones={tones} region={s.region} view={viewOf(s)} spread={0} nudge={0} nearId={s.id} tight focusId={null} focusLabel={null} onPick={() => undefined} onReady={() => undefined} />
      <p className={cn('pointer-events-none absolute left-5 right-16 top-4 text-[20px] leading-6 tracking-tight', displayFont)}>{s.name}</p>
      <p className="absolute bottom-2 left-5 text-[11px] text-[#fff]/50">
        3D: <Credit c={ANATOMY_CREDIT.base} name="BodyParts3D" /> (CC BY), <Credit c={ANATOMY_CREDIT.extra} name="Z-Anatomy" /> (CC BY-SA)
      </p>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Close the 3D body" className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-[#fff]/10">
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  )
}

const TONES: Pastel[] = ['sky', 'butter', 'lilac', 'peach', 'mint']

/** "See it in 3D": the parts some notes talk about, one tap each. Nothing when there are none to show. */
export function SeeInBody({ text, className }: { text: string; className?: string }) {
  const areas = useOpenAreas()
  const parts = useMemo(() => bodyParts(text, 12).filter((s) => inAreas(s, areas)), [text, areas])
  const [open, setOpen] = useState<string | null>(null)
  if (parts.length === 0) return null
  const part = structureById(open)
  return (
    <section aria-label="See it in 3D" className={className}>
      <h2 className={cn('text-[22px] leading-7 tracking-tight text-rh-ink', displayFont)}>See it in 3D <NewTag since={GAMA_SINCE} className="align-middle" /></h2>
      <div className="scrollbar-hide -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
        {parts.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={open === s.id}
            onClick={() => {
              tick()
              setOpen(open === s.id ? null : s.id)
            }}
            className={cn('h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition active:scale-95', open === s.id ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : PASTEL[TONES[i % TONES.length]])}
          >
            {s.name.match(/\(([A-Z]{3,6})\)/)?.[1] ?? s.name}
          </button>
        ))}
      </div>
      {part && (
        <>
          <BodyPeek id={part.id} areas={areas} onClose={() => setOpen(null)} className="mt-3 h-80" />
          <p className="mt-3 text-[15px] leading-6 text-rh-ink/70">{part.clinic}</p>
          {!areasOf(part).some((a) => CHECKED_AREAS.includes(a)) && <p className="mt-1 text-sm leading-5 text-rh-ink/50">{CHECKING}</p>}
        </>
      )}
    </section>
  )
}
