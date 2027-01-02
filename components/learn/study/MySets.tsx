'use client'

/** A learner's own notes: the card that gets the first lecture in, and the sets they've made. */

import Link from 'next/link'
import { Layers, Loader2, Plus, Upload } from '@/components/icons'
import { MASTERY } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { Gama } from '../gama/Gama'
import { displayFont } from '../shared'
import { WAYS } from './MakeSet'
import { DOT } from './MasteryRow'
import { PASTEL, type Pastel } from './play'
import { newSetPath, setPath, STUDY_PATH, type MySet } from './studyApi'

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const TONES: Pastel[] = ['lilac', 'peach', 'sky', 'butter', 'mint']
const INK = 'text-[rgb(11_19_18)]'
/** The example set, for someone without a lecture to hand */
export const EXAMPLE_PATH = `${STUDY_PATH}?example=1`

/** Nothing added yet: one thing to do. */
export function FirstLecture({ className, student = true, onLater }: { className?: string; student?: boolean; onLater?: () => void }) {
  return (
    <section className={cn('overflow-hidden rounded-[2.25rem] px-5 pb-5 pt-4 sm:px-8 sm:pb-8', PASTEL.mint, className)}>
      <div className="flex items-end justify-between gap-2">
        <h2 className={cn('pb-4 text-[34px] leading-[1.05] tracking-tight sm:text-[48px]', displayFont)}>{student ? 'Add your first lecture' : 'Turn your notes into cards'}</h2>
        <Gama pose="point" className="h-32 w-auto shrink-0 sm:h-44" />
      </div>
      <p className="text-[16px] leading-6 opacity-75">In about a minute you get flashcards, a test and a podcast from it.</p>
      <Link href={newSetPath('upload')} className={cn('mt-5 flex h-14 items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-base font-semibold transition active:scale-[0.98]', INK)}>
        <Upload className="h-4 w-4" /> Upload slides or photos
      </Link>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        {WAYS.filter((w) => w.id !== 'upload').map(({ id, label, icon: Icon }) => (
          <Link key={id} href={newSetPath(id)} className={cn('flex h-12 items-center justify-center gap-2 rounded-full bg-[#fff]/80 text-[15px] font-semibold transition active:scale-[0.98]', INK)}>
            <Icon className="h-4 w-4" /> {id === 'paste' ? 'Paste notes' : 'Record it'}
          </Link>
        ))}
      </div>
      <p className="mt-4 text-center text-[15px]">
        No notes with you?{' '}
        <Link href={EXAMPLE_PATH} className="font-semibold underline underline-offset-4">
          Try an example
        </Link>
      </p>
      {onLater && (
        <button type="button" onClick={onLater} className="-mb-2 mt-1 h-11 w-full text-[15px] opacity-60">
          Not now
        </button>
      )}
    </section>
  )
}

/** Three ways in, for someone who already has a set. */
export function AddNotes({ className }: { className?: string }) {
  return (
    <div className={cn('grid grid-cols-3 gap-2.5', className)}>
      {WAYS.map(({ id, label, icon: Icon, tone }) => (
        <Link key={id} href={newSetPath(id)} className={cn('flex h-24 flex-col justify-between rounded-3xl p-3.5 transition active:scale-95', PASTEL[tone])}>
          <Icon className="h-5 w-5" />
          <span className="text-[15px] font-semibold">{label}</span>
        </Link>
      ))}
    </div>
  )
}

export function SetCard({ set: s, index, className }: { set: MySet; index: number; className?: string }) {
  return (
    <Link href={setPath(s.id)} className={cn('flex h-full min-h-36 flex-col justify-between rounded-[1.75rem] learn-raise bg-white p-5 shadow-soft transition active:scale-[0.98]', className)}>
      <span className="flex items-start justify-between gap-3">
        <span className="line-clamp-2 text-lg font-semibold leading-6 text-rh-ink">{s.title}</span>
        <span aria-hidden className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', PASTEL[TONES[index % TONES.length]])}>{s.making ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}</span>
      </span>
      <span className="mt-4 block text-sm text-rh-ink/55">
        {s.making && s.cards === 0 ? 'Being made now' : `${plural(s.cards, 'card')}, ${s.due > 0 ? `${s.due} due` : plural(s.questions, 'question')}`}
        {s.cards > 0 && (
          <span className="mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {MASTERY.map((m) => s.mastery[m.id] > 0 && <span key={m.id} className={DOT[m.id]} style={{ flexGrow: s.mastery[m.id], flexBasis: 0 }} />)}
          </span>
        )}
      </span>
    </Link>
  )
}

/** Home: the newest few in a row you can swipe, and a way to add another. */
export function SetsRow({ sets }: { sets: MySet[] }) {
  return (
    <ul className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label="Your notes">
      <li className="shrink-0 snap-start scroll-ml-4">
        <Link href={newSetPath('upload')} className={cn('flex h-full min-h-36 w-28 flex-col justify-between rounded-[1.75rem] p-5 transition active:scale-95', PASTEL.mint)}>
          <Plus className="h-6 w-6" />
          <span className="text-[16px] font-semibold leading-5">Add notes</span>
        </Link>
      </li>
      {sets.slice(0, 6).map((s, i) => (
        <li key={s.id} className="w-60 shrink-0 snap-start scroll-ml-4">
          <SetCard set={s} index={i} />
        </li>
      ))}
    </ul>
  )
}
