'use client'

/**
 * Admin › Learn › a course › Exams (Dec 2026). The exam settings, each lesson's transcript, and the
 * question bank per lesson plus the final-exam bank. "Draft with AI" writes questions from the
 * lesson transcript; they stay drafts until an editor approves them (learners only see approved).
 * Backend: convex/learnExams.ts, convex/learnExamAi.ts.
 */

import { useEffect, useRef, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Check, ChevronDown, ClipboardCheck, FileText, Loader2, Pencil, Plus, Trash2, Upload, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Id } from '@/convex/_generated/dataModel'
import { checkboxClass, fieldClass, textareaFieldClass } from '@/components/admin/ui'
import { cardClass, Panel, primaryButtonClass, softButtonClass, StatusBadge } from '@/components/admin/kit'
import { errorMessage } from '@/components/partners/portal/shared'
import { AdminDrawer, Field } from '@/components/admin/learn/drawer'
import { examAdminApi, type AdminCourseQuestions, type AdminLessonRow, type AdminQuestion, type QuestionInput } from '@/components/learn/exams/examApi'
import { DEFAULT_EXAM, formatStamp, type ExamSettings } from '@/lib/learn/exams'
import { LEARN_SKILLS, skillLabel } from '@/lib/learn/skills'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'

type CourseId = Id<'learnVideoCourses'>
type LessonId = Id<'learnVideoLessons'>
const FINAL = 'final'

// ─────────────────────────────────────────────────────────────────────────────
// Settings
// ─────────────────────────────────────────────────────────────────────────────

function NumberField({ label, value, onChange, min, max, suffix }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; suffix?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className={cn(fieldClass, 'w-24')}
        />
        {suffix && <span className="text-xs text-neutral-500">{suffix}</span>}
      </span>
    </label>
  )
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className={cn(checkboxClass, 'mt-0.5')} />
      <span>
        <span className="block text-sm font-medium text-rh-ink dark:text-white">{label}</span>
        {hint && <span className="block text-xs text-neutral-500 dark:text-neutral-400">{hint}</span>}
      </span>
    </label>
  )
}

function SettingsForm({ courseId, settings }: { courseId: CourseId; settings: ExamSettings }) {
  const save = useMutation(examAdminApi.saveSettings)
  const [draft, setDraft] = useState<ExamSettings>(settings)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ExamSettings>(key: K, value: ExamSettings[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const changed = JSON.stringify(draft) !== JSON.stringify(settings)
  return (
    <div className="space-y-5 px-5 pb-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Toggle label="Lesson checks" hint="A few questions after each lesson. Practice: retake any time." checked={draft.lessonChecks} onChange={(v) => set('lessonChecks', v)} />
        <Toggle label="Final exam" hint="Opens once every lesson is done." checked={draft.finalEnabled} onChange={(v) => set('finalEnabled', v)} />
        <Toggle label="Certificate" hint="Passing the final exam earns a course certificate." checked={draft.certificate} onChange={(v) => set('certificate', v)} />
      </div>
      <div className="flex flex-wrap gap-4">
        <NumberField label="Questions per lesson check" value={draft.lessonCheckSize} onChange={(n) => set('lessonCheckSize', n)} min={1} max={10} />
        <NumberField label="Multiple choice in the final" value={draft.finalSize} onChange={(n) => set('finalSize', n)} min={1} max={60} />
        <NumberField label="Written cases in the final" value={draft.writtenCount} onChange={(n) => set('writtenCount', n)} min={0} max={5} />
        <NumberField label="Pass mark" value={draft.passMark} onChange={(n) => set('passMark', n)} min={1} max={100} suffix="%" />
        <NumberField label="Time limit (0 = none)" value={draft.timeLimitMin} onChange={(n) => set('timeLimitMin', n)} min={0} max={240} suffix="min" />
        <NumberField label="Tries" value={draft.maxAttempts} onChange={(n) => set('maxAttempts', n)} min={1} max={10} suffix="24 h apart" />
      </div>
      <div className="flex gap-2">
        <Button
          className={primaryButtonClass}
          disabled={!changed || busy}
          onClick={async () => {
            setBusy(true)
            try {
              await save({ courseId, exam: draft })
              toast.success('Exam settings saved')
            } catch (err) {
              toast.error(errorMessage(err, 'Couldn’t save. Try again.'))
            } finally {
              setBusy(false)
            }
          }}
        >
          Save settings
        </Button>
        {changed && (
          <Button variant="ghost" className="rounded-xl" onClick={() => setDraft(settings)}>
            Undo
          </Button>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Question editor
// ─────────────────────────────────────────────────────────────────────────────

type Draft = Omit<QuestionInput, 'courseId'> & { lessonKey: string }

function blank(lessonKey: string): Draft {
  return { lessonKey, kind: 'mcq', scenario: '', prompt: '', options: ['', '', '', ''], answer: 0, explanation: '', rubric: [{ point: '', marks: 1 }], modelAnswer: '', skill: 'knowledge' }
}

function fromQuestion(q: AdminQuestion): Draft {
  return {
    questionId: q.id,
    lessonKey: q.lessonId ?? FINAL,
    kind: q.kind,
    scenario: q.scenario,
    prompt: q.prompt,
    options: q.kind === 'mcq' ? [...q.options] : ['', '', '', ''],
    answer: Math.max(0, q.answer),
    explanation: q.explanation,
    rubric: q.rubric.length ? q.rubric.map((r) => ({ id: r.id, point: r.point, marks: r.marks })) : [{ point: '', marks: 1 }],
    modelAnswer: q.modelAnswer,
    skill: q.skill,
  }
}

function QuestionDrawer({
  open,
  onClose,
  courseId,
  lessons,
  initial,
}: {
  open: boolean
  onClose: () => void
  courseId: CourseId
  lessons: AdminLessonRow[]
  initial: Draft | null
}) {
  const save = useMutation(examAdminApi.saveQuestion)
  const [d, setD] = useState<Draft>(initial ?? blank(FINAL))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setD(initial ?? blank(FINAL))
  }, [open, initial])
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((x) => ({ ...x, [key]: value }))

  const submit = async (approve: boolean) => {
    setBusy(true)
    try {
      await save({
        questionId: d.questionId,
        courseId,
        lessonId: d.lessonKey === FINAL ? undefined : (d.lessonKey as LessonId),
        kind: d.kind,
        scenario: d.scenario,
        prompt: d.prompt,
        options: d.kind === 'mcq' ? d.options : [],
        answer: d.kind === 'mcq' ? d.answer : -1,
        explanation: d.explanation,
        rubric: d.kind === 'written' ? d.rubric : undefined,
        modelAnswer: d.kind === 'written' ? d.modelAnswer : undefined,
        skill: d.skill,
        approve,
      })
      toast.success(approve ? 'Saved and approved' : 'Saved as a draft')
      playSound('success')
      onClose()
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t save the question.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AdminDrawer
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={d.questionId ? 'Edit question' : 'New question'}
      description="Learners only see approved questions."
      footer={
        <>
          <Button className={primaryButtonClass} disabled={busy} onClick={() => void submit(true)}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />} Save and approve
          </Button>
          <Button variant="ghost" className={softButtonClass} disabled={busy} onClick={() => void submit(false)}>
            Save as draft
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex gap-2">
          {(['mcq', 'written'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => set('kind', k)}
              className={cn(
                'flex-1 rounded-xl border px-3 py-2 text-sm font-medium',
                d.kind === k ? 'border-rh-ink bg-rh-ink text-white dark:border-rh-lime dark:bg-rh-lime dark:text-rh-ink' : 'border-black/10 text-neutral-600 dark:border-white/10 dark:text-neutral-300'
              )}
            >
              {k === 'mcq' ? 'Multiple choice' : 'Written case'}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Where it's asked" htmlFor="q-lesson">
            <select id="q-lesson" value={d.lessonKey} onChange={(e) => set('lessonKey', e.target.value)} className={fieldClass}>
              <option value={FINAL}>Final exam only</option>
              {lessons.map((l, i) => (
                <option key={l.lessonId} value={l.lessonId}>
                  Lesson {i + 1}: {l.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Skill" htmlFor="q-skill">
            <select id="q-skill" value={d.skill} onChange={(e) => set('skill', e.target.value)} className={fieldClass}>
              {LEARN_SKILLS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Patient case (optional)" htmlFor="q-scenario" hint="A short fictional case read before the question.">
          <textarea id="q-scenario" rows={3} value={d.scenario} onChange={(e) => set('scenario', e.target.value)} className={textareaFieldClass} />
        </Field>
        <Field label="Question" htmlFor="q-prompt">
          <textarea id="q-prompt" rows={3} value={d.prompt} onChange={(e) => set('prompt', e.target.value)} className={textareaFieldClass} />
        </Field>

        {d.kind === 'mcq' ? (
          <Field label="Answers" hint="Tick the right one. Learners see them in a random order.">
            <div className="space-y-2">
              {d.options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="radio" name="q-answer" checked={d.answer === i} onChange={() => set('answer', i)} className="h-4 w-4 accent-rh-lime" aria-label={`Answer ${i + 1} is right`} />
                  <input
                    value={o}
                    onChange={(e) => set('options', d.options.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder={`Answer ${i + 1}`}
                    className={fieldClass}
                  />
                  {d.options.length > 2 && (
                    <button
                      type="button"
                      aria-label="Remove answer"
                      onClick={() => {
                        set('options', d.options.filter((_, j) => j !== i))
                        if (d.answer >= i && d.answer > 0) set('answer', d.answer - 1)
                      }}
                      className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-rose-600 dark:hover:bg-white/[0.06]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              {d.options.length < 6 && (
                <button type="button" onClick={() => set('options', [...d.options, ''])} className="text-xs font-semibold text-rh-ink hover:underline dark:text-rh-lime">
                  + Add an answer
                </button>
              )}
            </div>
          </Field>
        ) : (
          <>
            <Field label="Marking guide" hint="The points a good answer makes. The AI only gives a mark when the answer clearly makes the point.">
              <div className="space-y-2">
                {(d.rubric ?? []).map((r, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <textarea
                      rows={2}
                      value={r.point}
                      onChange={(e) => set('rubric', (d.rubric ?? []).map((x, j) => (j === i ? { ...x, point: e.target.value } : x)))}
                      placeholder={`Point ${i + 1}`}
                      className={textareaFieldClass}
                    />
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={r.marks}
                      aria-label="Marks"
                      onChange={(e) => set('rubric', (d.rubric ?? []).map((x, j) => (j === i ? { ...x, marks: Number(e.target.value) } : x)))}
                      className={cn(fieldClass, 'w-16')}
                    />
                    <button
                      type="button"
                      aria-label="Remove point"
                      onClick={() => set('rubric', (d.rubric ?? []).filter((_, j) => j !== i))}
                      className="mt-2 rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-rose-600 dark:hover:bg-white/[0.06]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                {(d.rubric ?? []).length < 10 && (
                  <button type="button" onClick={() => set('rubric', [...(d.rubric ?? []), { point: '', marks: 1 }])} className="text-xs font-semibold text-rh-ink hover:underline dark:text-rh-lime">
                    + Add a point
                  </button>
                )}
              </div>
            </Field>
            <Field label="Model answer" htmlFor="q-model" hint="Shown to learners once they pass or use their tries.">
              <textarea id="q-model" rows={4} value={d.modelAnswer} onChange={(e) => set('modelAnswer', e.target.value)} className={textareaFieldClass} />
            </Field>
          </>
        )}
        <Field label="Why (explanation)" htmlFor="q-why" hint="One or two sentences learners see with the answer.">
          <textarea id="q-why" rows={2} value={d.explanation} onChange={(e) => set('explanation', e.target.value)} className={textareaFieldClass} />
        </Field>
      </div>
    </AdminDrawer>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Transcript editor
// ─────────────────────────────────────────────────────────────────────────────

function TranscriptDrawer({ lesson, onClose }: { lesson: AdminLessonRow | null; onClose: () => void }) {
  const data = useQuery(examAdminApi.transcript, lesson ? { lessonId: lesson.lessonId } : 'skip')
  const save = useMutation(examAdminApi.saveTranscript)
  const transcribe = useAction(examAdminApi.transcribe)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'save' | 'auto' | null>(null)
  const loaded = useRef<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!lesson) {
      loaded.current = null
      return
    }
    if (data !== undefined && loaded.current !== lesson.lessonId) {
      loaded.current = lesson.lessonId
      setText(data?.text ?? '')
    }
  }, [data, lesson])

  const auto = async () => {
    if (!lesson) return
    setBusy('auto')
    try {
      const r = await transcribe({ lessonId: lesson.lessonId })
      toast[r === 'failed' ? 'error' : 'success'](
        r === 'ready' ? 'Transcript ready' : r === 'waiting' ? 'Making the audio track first. The transcript follows in a few minutes.' : r === 'skipped' ? 'It already has a transcript.' : 'The transcript couldn’t be made. Paste it instead.'
      )
      loaded.current = null
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t transcribe this lesson.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminDrawer
      open={lesson !== null}
      onOpenChange={(o) => !o && onClose()}
      title={lesson ? `Transcript: ${lesson.title}` : 'Transcript'}
      description="The AI tutor and question drafts work from this. Paste or upload WebVTT, SRT, timed lines or plain text."
      footer={
        <>
          <Button
            className={primaryButtonClass}
            disabled={busy !== null || !lesson}
            onClick={async () => {
              if (!lesson) return
              setBusy('save')
              try {
                const r = await save({ lessonId: lesson.lessonId, text })
                toast.success(r.segments ? `Saved (${r.segments} parts${r.timed ? ', with times' : ''})` : 'Transcript removed')
                onClose()
              } catch (err) {
                toast.error(errorMessage(err, 'Couldn’t save the transcript.'))
              } finally {
                setBusy(null)
              }
            }}
          >
            Save transcript
          </Button>
          {lesson && lesson.hosting !== 'file' && (
            <Button variant="ghost" className={softButtonClass} disabled={busy !== null} onClick={() => void auto()}>
              {busy === 'auto' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Transcribe from the video
            </Button>
          )}
        </>
      }
    >
      {data?.error && data.status !== 'ready' && <p className="mb-3 rounded-xl bg-rh-peach px-3 py-2 text-sm text-[#b4690e]">{data.error}</p>}
      <div className="mb-3 flex items-center gap-2">
        <input
          ref={file}
          type="file"
          accept=".vtt,.srt,.txt,text/vtt,text/plain"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) setText(await f.text())
            e.target.value = ''
          }}
        />
        <Button variant="ghost" className={softButtonClass} onClick={() => file.current?.click()}>
          <Upload className="mr-2 h-4 w-4" /> Upload a file
        </Button>
        {data && <span className="text-xs text-neutral-500">{data.segments} parts · {data.source === 'manual' ? 'typed in' : data.source === 'youtube' ? 'from YouTube' : 'from the audio'}</span>}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={22}
        placeholder={'[0:00] Welcome to this lesson on…\n\n[0:35] The first thing to check is…'}
        className={cn(textareaFieldClass, 'font-mono text-xs')}
      />
    </AdminDrawer>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// The bank
// ─────────────────────────────────────────────────────────────────────────────

function QuestionCard({ q, onEdit }: { q: AdminQuestion; onEdit: () => void }) {
  const setStatus = useMutation(examAdminApi.setStatus)
  const remove = useMutation(examAdminApi.deleteQuestion)
  const act = (fn: () => Promise<unknown>, done: string) =>
    fn()
      .then(() => toast.success(done))
      .catch((err) => toast.error(errorMessage(err, 'Something went wrong.')))
  return (
    <li className={cn('rounded-xl border p-3', q.status === 'draft' ? 'border-dashed border-amber-300 dark:border-amber-300/40' : 'border-black/[0.06] dark:border-white/[0.08]')}>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge tone={q.status === 'approved' ? 'green' : q.status === 'draft' ? 'amber' : 'neutral'}>{q.status === 'approved' ? 'Approved' : q.status === 'draft' ? 'Draft' : 'Retired'}</StatusBadge>
        <StatusBadge>{q.kind === 'mcq' ? 'Multiple choice' : 'Written case'}</StatusBadge>
        {q.source === 'ai' && <StatusBadge tone="teal">AI draft</StatusBadge>}
        <span className="text-[11px] text-neutral-500">{skillLabel(q.skill)}</span>
        {q.sourceSec !== null && <span className="text-[11px] text-neutral-500">· at {formatStamp(q.sourceSec)}</span>}
        {q.seen > 0 && <span className="text-[11px] text-neutral-500">· {q.correctPct}% right of {q.seen}</span>}
      </div>
      {q.scenario && <p className="mt-2 whitespace-pre-line rounded-lg bg-rh-cream px-2.5 py-1.5 text-xs leading-5 text-rh-ink/80 dark:bg-white/[0.04] dark:text-neutral-300">{q.scenario}</p>}
      <p className="mt-2 whitespace-pre-line text-sm font-medium text-rh-ink dark:text-white">{q.prompt}</p>
      {q.kind === 'mcq' ? (
        <ul className="mt-1.5 space-y-0.5">
          {q.options.map((o, i) => (
            <li key={i} className={cn('flex gap-1.5 text-xs leading-5', i === q.answer ? 'font-semibold text-[#047857] dark:text-rh-lime' : 'text-neutral-600 dark:text-neutral-400')}>
              {i === q.answer ? <Check className="mt-1 h-3 w-3 shrink-0" /> : <span className="w-3 shrink-0" />}
              {o}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-1.5 space-y-0.5">
          {q.rubric.map((r) => (
            <li key={r.id} className="text-xs leading-5 text-neutral-600 dark:text-neutral-400">
              • {r.point} <span className="text-neutral-400">({r.marks})</span>
            </li>
          ))}
        </ul>
      )}
      {q.explanation && <p className="mt-1.5 text-xs italic leading-5 text-neutral-500">{q.explanation}</p>}
      <div className="mt-2 flex flex-wrap gap-1">
        {q.status !== 'approved' && (
          <Button size="sm" className={cn(primaryButtonClass, 'h-8')} onClick={() => void act(() => setStatus({ questionId: q.id, status: 'approved' }), 'Approved')}>
            <Check className="mr-1 h-3.5 w-3.5" /> Approve
          </Button>
        )}
        <Button size="sm" variant="ghost" className="h-8 rounded-lg" onClick={onEdit}>
          <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
        </Button>
        {q.status === 'approved' && (
          <Button size="sm" variant="ghost" className="h-8 rounded-lg" onClick={() => void act(() => setStatus({ questionId: q.id, status: 'retired' }), 'Retired: it won’t be asked again')}>
            Retire
          </Button>
        )}
        {q.status === 'retired' && (
          <Button size="sm" variant="ghost" className="h-8 rounded-lg" onClick={() => void act(() => setStatus({ questionId: q.id, status: 'draft' }), 'Back to draft')}>
            Restore
          </Button>
        )}
        {q.status !== 'approved' && (
          <Button size="sm" variant="ghost" className="h-8 rounded-lg text-rose-600 hover:text-rose-700" onClick={() => void act(() => remove({ questionId: q.id }), q.seen ? 'Retired' : 'Deleted')}>
            <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
          </Button>
        )}
      </div>
    </li>
  )
}

function DraftDialog({
  target,
  onClose,
  courseId,
}: {
  target: { lessonId: LessonId | null; title: string } | null
  onClose: () => void
  courseId: CourseId
}) {
  const draft = useAction(examAdminApi.draft)
  const [mcq, setMcq] = useState(5)
  const [written, setWritten] = useState(1)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md dark:border-white/10 dark:bg-rh-ink-2">
        <DialogHeader>
          <DialogTitle className="dark:text-white">Draft questions with AI</DialogTitle>
          <DialogDescription>
            From {target?.lessonId ? 'this lesson’s' : 'every lesson’s'} transcript. They arrive as drafts: read, edit and approve each one.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-4">
          <NumberField label="Multiple choice" value={mcq} onChange={setMcq} min={0} max={10} />
          <NumberField label="Written cases" value={written} onChange={setWritten} min={0} max={3} />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="rounded-xl" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            className={primaryButtonClass}
            disabled={busy || mcq + written === 0}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await draft({ courseId, lessonId: target?.lessonId ?? undefined, mcq, written })
                toast.success(`${r.saved} draft${r.saved === 1 ? '' : 's'} added${r.saved < r.asked ? ` (${r.asked - r.saved} didn’t pass the checks)` : ''}`)
                playSound('success')
                onClose()
              } catch (err) {
                toast.error(errorMessage(err, 'The AI couldn’t draft questions just now.'))
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} {busy ? 'Writing…' : 'Draft'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function TranscriptChip({ lesson }: { lesson: AdminLessonRow }) {
  const t = lesson.transcript
  if (!t) return <StatusBadge>No transcript</StatusBadge>
  if (t.status === 'working') return <StatusBadge tone="amber">Transcribing…</StatusBadge>
  if (t.status === 'failed') return <StatusBadge tone="red">Transcript failed</StatusBadge>
  return <StatusBadge tone="green">Transcript ready</StatusBadge>
}

function Section({
  title,
  lesson,
  questions,
  courseId,
  onAdd,
  onEdit,
  onDraft,
  onTranscript,
}: {
  title: string
  lesson: AdminLessonRow | null
  questions: AdminQuestion[]
  courseId: CourseId
  onAdd: () => void
  onEdit: (q: AdminQuestion) => void
  onDraft: () => void
  onTranscript: () => void
}) {
  const approveDrafts = useMutation(examAdminApi.approveDrafts)
  const [open, setOpen] = useState(false)
  const drafts = questions.filter((q) => q.status === 'draft')
  const approved = questions.filter((q) => q.status === 'approved')
  const retired = questions.filter((q) => q.status === 'retired')
  return (
    <li className="border-t border-black/[0.05] first:border-t-0 dark:border-white/[0.06]">
      <div className="flex flex-wrap items-center gap-2 px-5 py-3">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open}>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-neutral-400 transition-transform', !open && '-rotate-90')} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-rh-ink dark:text-white">{title}</span>
            <span className="block text-xs text-neutral-500">
              {approved.length} approved{drafts.length ? ` · ${drafts.length} to review` : ''}
              {retired.length ? ` · ${retired.length} retired` : ''}
            </span>
          </span>
        </button>
        {lesson && (
          <button type="button" onClick={onTranscript} className="inline-flex items-center gap-1.5" title="Transcript">
            <TranscriptChip lesson={lesson} />
            <FileText className="h-3.5 w-3.5 text-neutral-400" />
          </button>
        )}
        <Button size="sm" variant="ghost" className={cn(softButtonClass, 'h-8')} onClick={onDraft}>
          Draft with AI
        </Button>
        <Button size="sm" variant="ghost" className="h-8 rounded-lg" onClick={onAdd}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add
        </Button>
      </div>
      {open && (
        <div className="space-y-2 px-5 pb-4">
          {drafts.length > 1 && (
            <Button
              size="sm"
              className={cn(primaryButtonClass, 'h-8')}
              onClick={async () => {
                const n = await approveDrafts({ courseId, lessonId: lesson?.lessonId, questionIds: drafts.map((q) => q.id) })
                toast.success(`${n} approved`)
              }}
            >
              Approve all {drafts.length} drafts I’ve read
            </Button>
          )}
          {questions.length === 0 ? (
            <p className="text-sm text-neutral-500">No questions yet. Draft some with AI or add your own.</p>
          ) : (
            <ul className="space-y-2">
              {[...drafts, ...approved, ...retired].map((q) => (
                <QuestionCard key={q.id} q={q} onEdit={() => onEdit(q)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

export function ExamBuilder({ courseId }: { courseId: CourseId }) {
  const data = useQuery(examAdminApi.course, { courseId }) as AdminCourseQuestions | undefined
  const [editing, setEditing] = useState<Draft | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [transcriptFor, setTranscriptFor] = useState<AdminLessonRow | null>(null)
  const [draftFor, setDraftFor] = useState<{ lessonId: LessonId | null; title: string } | null>(null)
  const [showSettings, setShowSettings] = useState(false)

  if (data === undefined) {
    return (
      <Panel title="Exams">
        <div className="flex items-center gap-2 px-5 pb-5 text-sm text-neutral-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      </Panel>
    )
  }
  const byLesson = (key: string) => data.questions.filter((q) => (q.lessonId ?? FINAL) === key)
  const approved = data.questions.filter((q) => q.status === 'approved')
  const drafts = data.questions.filter((q) => q.status === 'draft').length
  const finalMcq = approved.filter((q) => q.kind === 'mcq').length
  const settings = data.settings ?? DEFAULT_EXAM

  return (
    <Panel
      title="Exams"
      description="Lesson checks, the final exam and the certificate. AI drafts questions from each lesson’s transcript; learners only see questions you approve."
      actions={
        <Button variant="ghost" className={softButtonClass} onClick={() => setShowSettings((s) => !s)}>
          {showSettings ? 'Hide settings' : 'Settings'}
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3 px-5 pb-4 pt-2 sm:grid-cols-4">
        {[
          { label: 'Approved questions', value: String(approved.length) },
          { label: 'Drafts to review', value: String(drafts) },
          { label: 'Final exams sat', value: String(data.stats.sittings) },
          { label: 'Pass rate', value: data.stats.passRate === null ? '–' : `${data.stats.passRate}%` },
        ].map((s) => (
          <div key={s.label} className={cn(cardClass, 'p-3')}>
            <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">{s.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-rh-ink dark:text-white">{s.value}</p>
          </div>
        ))}
      </div>
      {settings.finalEnabled && finalMcq < Math.min(5, settings.finalSize) && (
        <p className="mx-5 mb-4 flex items-start gap-2 rounded-xl bg-rh-peach px-3 py-2 text-sm text-[#b4690e] dark:bg-white/[0.05] dark:text-amber-300">
          <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0" />
          The final exam opens to learners once at least {Math.min(5, settings.finalSize)} multiple-choice questions are approved ({finalMcq} so far).
        </p>
      )}
      {showSettings && <SettingsForm key={JSON.stringify(settings)} courseId={courseId} settings={settings} />}

      <ul className="border-t border-black/[0.05] dark:border-white/[0.06]">
        {data.lessons.map((l, i) => (
          <Section
            key={l.lessonId}
            title={`Lesson ${i + 1}: ${l.title}`}
            lesson={l}
            questions={byLesson(l.lessonId)}
            courseId={courseId}
            onAdd={() => {
              setEditing(blank(l.lessonId))
              setDrawerOpen(true)
            }}
            onEdit={(q) => {
              setEditing(fromQuestion(q))
              setDrawerOpen(true)
            }}
            onDraft={() => setDraftFor({ lessonId: l.lessonId, title: l.title })}
            onTranscript={() => setTranscriptFor(l)}
          />
        ))}
        <Section
          title="Final exam only (whole-course questions)"
          lesson={null}
          questions={byLesson(FINAL)}
          courseId={courseId}
          onAdd={() => {
            setEditing(blank(FINAL))
            setDrawerOpen(true)
          }}
          onEdit={(q) => {
            setEditing(fromQuestion(q))
            setDrawerOpen(true)
          }}
          onDraft={() => setDraftFor({ lessonId: null, title: 'the whole course' })}
          onTranscript={() => {}}
        />
      </ul>

      <QuestionDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} courseId={courseId} lessons={data.lessons} initial={editing} />
      <TranscriptDrawer lesson={transcriptFor} onClose={() => setTranscriptFor(null)} />
      <DraftDialog target={draftFor} onClose={() => setDraftFor(null)} courseId={courseId} />
    </Panel>
  )
}
