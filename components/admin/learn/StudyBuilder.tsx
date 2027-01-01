'use client'

/**
 * Admin › Learn › a course › Flashcards and podcasts (Dec 2026). For each lesson: cards ("Draft with
 * AI" writes them from the transcript; learners see only approved ones) and the audio recap (write
 * or draft the script, record it, listen, then put it live). Backend: convex/learnStudy.ts.
 */

import { useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Check, ChevronDown, Headphones, Loader2, Pencil, Plus, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import type { Id } from '@/convex/_generated/dataModel'
import { fieldClass, textareaFieldClass } from '@/components/admin/ui'
import { Panel, primaryButtonClass, softButtonClass, StatusBadge } from '@/components/admin/kit'
import { errorMessage } from '@/components/partners/portal/shared'
import { AdminDrawer, Field } from '@/components/admin/learn/drawer'
import { NewTag } from '@/components/common/NewTag'
import { STUDY_SINCE, studyAdminApi, type AdminCard, type CourseStudy } from '@/components/learn/study/studyApi'
import { LEARN_SKILLS, skillLabel } from '@/lib/learn/skills'
import { formatStamp } from '@/lib/learn/exams'
import { formatRecap, parseRecap, RECAP_HOSTS, RECAP_MAX_CHARS } from '@/lib/learn/study'
import { cn } from '@/lib/utils'

type LessonId = Id<'learnVideoLessons'>
type Lesson = CourseStudy['lessons'][number]
type Draft = { cardId?: AdminCard['id']; lessonId: LessonId; scenario: string; front: string; back: string; skill: string; approved: boolean }

/** Runs one thing at a time, with its message. */
function useRun() {
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(key)
    try {
      await work()
      if (done) toast.success(done)
      return true
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t work. Try again.'))
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, run }
}

export function StudyBuilder({ courseId }: { courseId: Id<'learnVideoCourses'> }) {
  const data = useQuery(studyAdminApi.course, { courseId })
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  if (!data || data.lessons.length === 0) return null
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          Flashcards and podcasts <NewTag since={STUDY_SINCE} />
        </span>
      }
      description="Learners see a card or podcast only after someone here has checked and approved it."
    >
      <ul className="divide-y divide-neutral-200 border-t border-neutral-200 dark:divide-white/10 dark:border-white/10">
        {data.lessons.map((lesson) => {
          const cards = data.cards.filter((c) => c.lessonId === lesson.id)
          const drafts = cards.filter((c) => c.status === 'draft').length
          const live = cards.filter((c) => c.status === 'approved').length
          const open = openId === lesson.id
          return (
            <li key={lesson.id}>
              <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : lesson.id)} className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-rh-ink dark:text-white">{lesson.title}</span>
                  <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                    {live} live, {drafts} to check · {recapLine(lesson)}
                  </span>
                </span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-neutral-400 transition-transform', open && 'rotate-180')} />
              </button>
              {open && (
                <div className="space-y-6 px-5 pb-6">
                  {!lesson.hasTranscript && <p className="text-sm text-neutral-500 dark:text-neutral-400">Add this lesson’s transcript in Exams above, and AI can draft from it.</p>}
                  <Cards courseId={courseId} lesson={lesson} cards={cards} onEdit={setDraft} />
                  <Recap lesson={lesson} key={lesson.recap ? formatRecap(lesson.recap.turns) : 'none'} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {draft && <CardDrawer initial={draft} onClose={() => setDraft(null)} />}
    </Panel>
  )
}

function recapLine({ recap }: Lesson) {
  if (!recap) return 'no podcast'
  return { draft: 'podcast script written', making: 'recording the podcast', ready: 'podcast to check', live: 'podcast live', failed: 'podcast recording failed' }[recap.status]
}

function Cards({ courseId, lesson, cards, onEdit }: { courseId: Id<'learnVideoCourses'>; lesson: Lesson; cards: AdminCard[]; onEdit: (d: Draft) => void }) {
  const { busy, run } = useRun()
  const write = useAction(studyAdminApi.draftCards)
  const setCards = useMutation(studyAdminApi.setCards)
  const remove = useMutation(studyAdminApi.deleteCard)
  const drafts = cards.filter((c) => c.status === 'draft')
  const order = { draft: 0, approved: 1, retired: 2 }
  return (
    <section>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-semibold text-rh-ink dark:text-white">Flashcards</h4>
        <Button variant="outline" className={softButtonClass} onClick={() => onEdit({ lessonId: lesson.id, scenario: '', front: '', back: '', skill: 'knowledge', approved: false })}>
          <Plus className="mr-1.5 h-4 w-4" /> Write one
        </Button>
        <Button
          className={primaryButtonClass}
          disabled={!lesson.hasTranscript || busy !== null}
          onClick={() =>
            void run('write', async () => {
              const saved = await write({ lessonId: lesson.id, count: 12 })
              toast.success(saved > 0 ? `${saved} cards drafted. Check each one before it goes live.` : 'No new cards came back. The lesson may be covered already.')
            })
          }
        >
          {busy === 'write' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Draft 12 with AI
        </Button>
      </div>
      <ul className="mt-3 space-y-2">
        {[...cards]
          .sort((a, b) => order[a.status] - order[b.status])
          .map((c) => (
            <li key={c.id} className="rounded-2xl border border-neutral-200 p-4 dark:border-white/10">
              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                <StatusBadge tone={c.status === 'approved' ? 'green' : c.status === 'draft' ? 'amber' : 'neutral'}>{c.status === 'approved' ? 'Live' : c.status === 'draft' ? 'To check' : 'Retired'}</StatusBadge>
                {skillLabel(c.skill)}
                {c.source === 'ai' && ' · AI draft'}
                {c.sourceSec !== null && ` · taught at ${formatStamp(c.sourceSec)}`}
              </div>
              {c.scenario && <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">{c.scenario}</p>}
              <p className="mt-2 text-sm font-medium text-rh-ink dark:text-white">{c.front}</p>
              <p className="mt-1 whitespace-pre-line text-sm text-neutral-600 dark:text-neutral-300">{c.back}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {c.status !== 'approved' && (
                  <Button size="sm" className={primaryButtonClass} disabled={busy !== null} onClick={() => void run(c.id, () => setCards({ courseId, cardIds: [c.id], status: 'approved' }))}>
                    <Check className="mr-1 h-3.5 w-3.5" /> It’s right, approve
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className={softButtonClass}
                  onClick={() => onEdit({ cardId: c.id, lessonId: lesson.id, scenario: c.scenario, front: c.front, back: c.back, skill: c.skill, approved: c.status === 'approved' })}
                >
                  <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                </Button>
                {c.status === 'approved' ? (
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(c.id, () => setCards({ courseId, cardIds: [c.id], status: 'retired' }))}>
                    Take down
                  </Button>
                ) : (
                  c.status === 'draft' && (
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(c.id, () => remove({ cardId: c.id }))}>
                      <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                    </Button>
                  )
                )}
              </div>
            </li>
          ))}
      </ul>
      {drafts.length === 0 && cards.length === 0 && <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">No cards yet.</p>}
    </section>
  )
}

function CardDrawer({ initial, onClose }: { initial: Draft; onClose: () => void }) {
  const [card, setCard] = useState(initial)
  const save = useMutation(studyAdminApi.saveCard)
  const { busy, run } = useRun()
  const set = (patch: Partial<Draft>) => setCard((c) => ({ ...c, ...patch }))
  const submit = async (approve: boolean) => {
    const { approved: _approved, ...fields } = card
    if (await run('save', () => save({ ...fields, approve }), approve ? 'Card is live' : 'Card saved')) onClose()
  }
  return (
    <AdminDrawer open onOpenChange={(o) => !o && onClose()} title={card.cardId ? 'Edit card' : 'New card'}>
      <div className="space-y-4">
        <Field label="Patient (optional)">
          <textarea value={card.scenario} onChange={(e) => set({ scenario: e.target.value })} rows={2} maxLength={500} className={textareaFieldClass} />
        </Field>
        <Field label="Front: one question">
          <textarea value={card.front} onChange={(e) => set({ front: e.target.value })} rows={2} maxLength={400} className={textareaFieldClass} />
        </Field>
        <Field label="Back: the full answer">
          <textarea value={card.back} onChange={(e) => set({ back: e.target.value })} rows={4} maxLength={700} className={textareaFieldClass} />
        </Field>
        <Field label="Skill">
          <select value={card.skill} onChange={(e) => set({ skill: e.target.value })} className={fieldClass}>
            {LEARN_SKILLS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button className={primaryButtonClass} disabled={busy !== null} onClick={() => void submit(true)}>
            {card.approved ? 'Save' : 'Save and approve'}
          </Button>
          {!card.approved && (
            <Button variant="outline" className={softButtonClass} disabled={busy !== null} onClick={() => void submit(false)}>
              Save as draft
            </Button>
          )}
        </div>
      </div>
    </AdminDrawer>
  )
}

function Recap({ lesson }: { lesson: Lesson }) {
  const { recap } = lesson
  const saved = recap ? formatRecap(recap.turns) : ''
  const [text, setText] = useState(saved)
  const { busy, run } = useRun()
  const write = useAction(studyAdminApi.draftRecap)
  const save = useMutation(studyAdminApi.saveRecap)
  const record = useMutation(studyAdminApi.recordRecap)
  const setLive = useMutation(studyAdminApi.setRecapLive)
  const changed = text.trim() !== saved.trim()
  const making = recap?.status === 'making'
  const chars = parseRecap(text).reduce((s, t) => s + t.text.length, 0)
  const recorded = recap?.status === 'ready' || recap?.status === 'live'
  return (
    <section className="border-t border-neutral-200 pt-5 dark:border-white/10">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto flex items-center gap-2 text-sm font-semibold text-rh-ink dark:text-white">
          <Headphones className="h-4 w-4" /> Podcast
        </h4>
        {recap?.status === 'live' && <StatusBadge tone="green">Live</StatusBadge>}
        {!text && (
          <Button className={primaryButtonClass} disabled={!lesson.hasTranscript || busy !== null} onClick={() => void run('write', () => write({ lessonId: lesson.id }), 'Script drafted. Read it through before you record it.')}>
            {busy === 'write' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Draft the script with AI
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
        Start each line with “{RECAP_HOSTS.a}:” or “{RECAP_HOSTS.b}:”. Changing the script takes a live podcast down until you record it again.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={making}
        rows={text ? 12 : 4}
        placeholder={`${RECAP_HOSTS.a}: Today, one injury every physio sees…\n${RECAP_HOSTS.b}: …`}
        aria-label={`Podcast script for ${lesson.title}`}
        className={cn(textareaFieldClass, 'mt-3')}
      />
      <p className={cn('mt-1 text-xs tabular-nums', chars > RECAP_MAX_CHARS ? 'text-red-600' : 'text-neutral-500 dark:text-neutral-400')}>
        {chars.toLocaleString('en')} of {RECAP_MAX_CHARS.toLocaleString('en')} characters, about {Math.max(1, Math.round(chars / 900))} min
      </p>
      {recap?.status === 'failed' && <p className="mt-2 text-sm text-red-600">{recap.error}</p>}
      {recorded && !changed && recap?.url && <audio controls preload="none" src={recap.url} className="mt-3 w-full" />}
      <div className="mt-3 flex flex-wrap gap-2">
        {changed ? (
          <Button className={primaryButtonClass} disabled={busy !== null || !text.trim()} onClick={() => void run('save', () => save({ lessonId: lesson.id, text }), 'Script saved')}>
            Save script
          </Button>
        ) : (
          recap && (
            <>
              {recorded && (
                <Button className={primaryButtonClass} disabled={busy !== null} onClick={() => void run('live', () => setLive({ lessonId: lesson.id, live: recap.status !== 'live' }), recap.status === 'live' ? 'Podcast taken down' : 'Podcast is live')}>
                  {recap.status === 'live' ? 'Take it down' : 'I’ve listened, put it live'}
                </Button>
              )}
              <Button variant="outline" className={softButtonClass} disabled={making || busy !== null} onClick={() => void run('record', () => record({ lessonId: lesson.id }))}>
                {making && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {making ? 'Recording, about 2 minutes' : recorded ? 'Record again' : 'Record it'}
              </Button>
            </>
          )
        )}
      </div>
    </section>
  )
}
