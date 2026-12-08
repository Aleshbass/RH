'use client'

/**
 * /schools/<id>: a school's dashboard for its staff (lecturers, clinical tutors) and the Rehabify
 * team. Students who picked the school: points, streaks, exams, certificates, cases and skills;
 * and the exams (exam packs) the school sets them, with results.
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { BadgeCheck, ClipboardCheck, Loader2, Plus, Users } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { LEARN_SKILLS } from '@/lib/learn/skills'
import { cn } from '@/lib/utils'
import { displayFont, fieldClass, pillInk, pillOutline } from '../shared'
import { Avatar, Sheet, Skeleton } from '../social/ui'
import { errorText, relativeTime } from '../social/socialApi'
import { formatPoints } from '../points/pointsApi'
import { schoolApi, type SchoolDashboardData, type SchoolPack } from './schoolApi'

type Sort = 'month' | 'points' | 'exams' | 'skills'

const toInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const fromInput = (v: string) => new Date(v).getTime()

function PackSheet({
  open,
  onClose,
  schoolId,
  courses,
  pack,
}: {
  open: boolean
  onClose: () => void
  schoolId: Id<'learnSchools'>
  courses: SchoolDashboardData['courses']
  pack: SchoolPack | null
}) {
  const save = useMutation(schoolApi.savePack)
  const now = Date.now()
  const [title, setTitle] = useState(pack?.title ?? '')
  const [description, setDescription] = useState(pack?.description ?? '')
  const [courseIds, setCourseIds] = useState<string[]>(pack?.courseIds ?? [])
  const [skills, setSkills] = useState<string[]>(pack?.skills ?? [])
  const [size, setSize] = useState(pack?.size ?? 20)
  const [written, setWritten] = useState(pack?.writtenCount ?? 0)
  const [passMark, setPassMark] = useState(pack?.passMark ?? 60)
  const [time, setTime] = useState(pack?.timeLimitMin ?? 30)
  const [opensAt, setOpensAt] = useState(toInput(pack?.opensAt ?? now))
  const [closesAt, setClosesAt] = useState(toInput(pack?.closesAt ?? now + 7 * 86_400_000))
  const [busy, setBusy] = useState(false)

  const submit = async (status: 'draft' | 'open') => {
    setBusy(true)
    try {
      await save({
        packId: pack?.id,
        schoolId,
        title,
        description,
        courseIds: courseIds as Id<'learnVideoCourses'>[],
        skills,
        size,
        writtenCount: written,
        passMark,
        timeLimitMin: time,
        opensAt: fromInput(opensAt),
        closesAt: fromInput(closesAt),
        status,
      })
      toast.success(status === 'open' ? 'Exam is open. Your students have been told.' : 'Saved as a draft')
      onClose()
    } catch (err) {
      toast.error(errorText(err, 'Couldn’t save the exam.'))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={pack ? 'Edit exam' : 'Set an exam'}
      wide
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => void submit('draft')} className={cn(pillOutline, 'h-11 px-5')}>
            Save as draft
          </button>
          <button type="button" disabled={busy} onClick={() => void submit('open')} className={cn(pillInk, 'h-11 px-5')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Open it to students'}
          </button>
        </div>
      }
    >
      <div className="space-y-5 pt-2">
        <label className="block">
          <span className="text-sm font-semibold text-rh-ink">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Year 3 MSK mid-semester check" className={cn(fieldClass, 'mt-2')} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-rh-ink">Note to students (optional)</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={cn(fieldClass, 'mt-2 h-auto py-2')} />
        </label>
        <div>
          <p className="text-sm font-semibold text-rh-ink">Questions from these courses</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {courses.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => toggle(courseIds, setCourseIds, c.id)}
                className={cn('rounded-full px-3 py-1.5 text-sm font-semibold', courseIds.includes(c.id) ? 'bg-rh-ink text-white' : 'bg-rh-cream text-rh-ink/70')}
              >
                {c.title}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold text-rh-ink">
            Only these skills <span className="font-normal text-rh-ink/45">(none = all)</span>
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {LEARN_SKILLS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => toggle(skills, setSkills, s.id)}
                className={cn('rounded-full px-3 py-1.5 text-xs font-semibold', skills.includes(s.id) ? 'bg-rh-ink text-white' : 'bg-rh-cream text-rh-ink/70')}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Multiple choice', value: size, set: setSize, min: 1, max: 60 },
            { label: 'Written cases', value: written, set: setWritten, min: 0, max: 5 },
            { label: 'Pass mark %', value: passMark, set: setPassMark, min: 1, max: 100 },
            { label: 'Minutes (0 = none)', value: time, set: setTime, min: 0, max: 240 },
          ].map((f) => (
            <label key={f.label} className="block">
              <span className="text-xs font-semibold text-rh-ink/60">{f.label}</span>
              <input type="number" min={f.min} max={f.max} value={f.value} onChange={(e) => f.set(Number(e.target.value))} className={cn(fieldClass, 'mt-1')} />
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold text-rh-ink">Opens</span>
            <input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} className={cn(fieldClass, 'mt-2')} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-rh-ink">Closes</span>
            <input type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} className={cn(fieldClass, 'mt-2')} />
          </label>
        </div>
        <p className="text-xs leading-5 text-rh-ink/50">Questions come from the courses’ approved question banks, drawn fresh for each student. One sitting each.</p>
      </div>
    </Sheet>
  )
}

function PackResultsSheet({ packId, onClose }: { packId: Id<'learnExamPacks'> | null; onClose: () => void }) {
  const data = useQuery(schoolApi.packResults, packId ? { packId } : 'skip')
  return (
    <Sheet open={packId !== null} onClose={onClose} title={data?.title ?? 'Results'} wide>
      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-rh-ink/40" />
      ) : (
        <div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Sat it', value: String(data.sat) },
              { label: 'Pass rate', value: data.passRate === null ? '–' : `${data.passRate}%` },
              { label: 'Average', value: data.average === null ? '–' : `${data.average}%` },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl bg-rh-cream p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-rh-ink/50">{s.label}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-rh-ink">{s.value}</p>
              </div>
            ))}
          </div>
          <ul className="mt-4 divide-y divide-rh-ink/[0.06]">
            {data.rows.map((r) => (
              <li key={r.attemptId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate text-rh-ink">{r.name}</span>
                <span className={cn('shrink-0 text-xs font-semibold', r.passed ? 'text-rh-success-ink' : 'text-rh-ink/55')}>
                  {r.status === 'marked' ? `${r.passed ? 'Passed' : 'Not passed'} · ${r.scorePct}%` : r.status === 'marking' ? 'Being marked' : 'In progress'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  )
}

export function SchoolDashboard({ schoolId }: { schoolId: string }) {
  const data = useQuery(schoolApi.dashboard, { schoolId: schoolId as Id<'learnSchools'> })
  const [sort, setSort] = useState<Sort>('month')
  const [editing, setEditing] = useState<{ pack: SchoolPack | null } | null>(null)
  const [results, setResults] = useState<Id<'learnExamPacks'> | null>(null)

  const students = useMemo(() => {
    const list = [...(data?.students ?? [])]
    const key = (s: (typeof list)[number]) =>
      sort === 'month' ? s.monthPoints : sort === 'points' ? s.points : sort === 'exams' ? (s.examAverage ?? -1) : (s.skillAverage ?? -1)
    return list.sort((a, b) => key(b) - key(a))
  }, [data, sort])

  if (data === undefined) {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 pt-10 sm:px-6">
        <Skeleton className="h-12 w-1/2" />
        <Skeleton className="mt-6 h-64 rounded-3xl" />
      </main>
    )
  }
  if (data === null) {
    return (
      <main className="mx-auto w-full max-w-xl px-4 pt-16 text-center sm:px-6">
        <h1 className={cn('text-[28px] tracking-tight text-rh-ink', displayFont)}>For this school’s staff</h1>
        <p className="mt-2 text-rh-ink/60">Ask the Rehabify team to add you as staff for your school.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <p className="text-sm font-semibold text-rh-ink/50">School dashboard</p>
      <h1 className={cn('mt-1 flex items-center gap-2 text-[30px] leading-tight tracking-tight text-rh-ink sm:text-[42px]', displayFont)}>
        {data.school.name}
        {data.school.verified && <BadgeCheck className="h-6 w-6 text-rh-success-ink" />}
      </h1>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Students', value: String(data.students.length) },
          { label: 'Active this week', value: String(data.activeThisWeek) },
          { label: 'Points this month', value: formatPoints(data.monthPoints) },
          { label: 'Certificates', value: String(data.students.reduce((s, x) => s + x.certificates, 0)) },
        ].map((s) => (
          <div key={s.label} className="rounded-3xl border border-rh-ink/[0.07] bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-rh-ink/50">{s.label}</p>
            <p className="mt-2 text-[26px] font-semibold leading-none tabular-nums text-rh-ink">{s.value}</p>
          </div>
        ))}
      </div>

      <section className="mt-8 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-rh-ink">
            <ClipboardCheck className="h-4 w-4" /> Exams you’ve set
          </h2>
          <button type="button" onClick={() => setEditing({ pack: null })} className={cn(pillInk, 'h-10 px-4 text-sm')}>
            <Plus className="h-4 w-4" /> Set an exam
          </button>
        </div>
        {data.packs.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-rh-ink/55">Set your students an exam drawn from Rehabify Learn’s reviewed question banks, and see the results here.</p>
        ) : (
          <ul className="mt-3 divide-y divide-rh-ink/[0.06]">
            {data.packs.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-rh-ink">{p.title}</span>
                  <span className="block text-xs text-rh-ink/50">
                    {p.status === 'draft' ? 'Draft' : Date.now() > p.closesAt ? 'Closed' : 'Open'} · {p.size + p.writtenCount} questions · closes{' '}
                    {new Date(p.closesAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                  </span>
                </span>
                <button type="button" onClick={() => setResults(p.id)} className="text-sm font-semibold text-rh-ink underline-offset-4 hover:underline">
                  Results
                </button>
                <button type="button" onClick={() => setEditing({ pack: p })} className="text-sm font-semibold text-rh-ink/60 hover:text-rh-ink">
                  Edit
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-rh-ink">
            <Users className="h-4 w-4" /> Students
          </h2>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={cn(fieldClass, 'w-auto')} aria-label="Sort students">
            <option value="month">Most points this month</option>
            <option value="points">Most points ever</option>
            <option value="exams">Best exam average</option>
            <option value="skills">Best skills</option>
          </select>
        </div>
        {students.length === 0 ? (
          <p className="mt-3 text-sm text-rh-ink/55">No students have picked this school yet. Share Rehabify Learn with your class.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-rh-ink/45">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Student</th>
                  <th className="px-3 py-2 font-semibold">This month</th>
                  <th className="px-3 py-2 font-semibold">Streak</th>
                  <th className="px-3 py-2 font-semibold">Exams</th>
                  <th className="px-3 py-2 font-semibold">Cases</th>
                  <th className="px-3 py-2 font-semibold">Skills</th>
                  <th className="px-3 py-2 font-semibold">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rh-ink/[0.06]">
                {students.map((s) => (
                  <tr key={s.userId}>
                    <td className="py-2.5 pr-3">
                      <span className="flex items-center gap-2.5">
                        <Avatar name={s.name} imageUrl={s.imageUrl} size={30} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-rh-ink">{s.name}</span>
                          <span className="block text-xs text-rh-ink/45">{[s.level, s.graduationYear ? `class of ${s.graduationYear}` : null].filter(Boolean).join(' · ')}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{formatPoints(s.monthPoints)}</td>
                    <td className="px-3 py-2.5 tabular-nums">{s.streak}d</td>
                    <td className="px-3 py-2.5 tabular-nums">
                      {s.examsPassed} passed{s.examAverage !== null ? ` · ${s.examAverage}%` : ''}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{s.casesPassed}</td>
                    <td className="px-3 py-2.5 tabular-nums">{s.skillAverage === null ? '–' : `${s.skillAverage}%`}</td>
                    <td className="px-3 py-2.5 text-xs text-rh-ink/55">{s.lastActive ? relativeTime(s.lastActive) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <PackSheet open onClose={() => setEditing(null)} schoolId={data.school.id} courses={data.courses} pack={editing.pack} key={editing.pack?.id ?? 'new'} />
      )}
      <PackResultsSheet packId={results} onClose={() => setResults(null)} />
      <p className="mt-8 text-xs text-rh-ink/45">
        Students choose their school themselves. Only staff added by the Rehabify team see this page.
      </p>
    </main>
  )
}
