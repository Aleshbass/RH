'use client'

/**
 * Admin › Learn › Schools & case of the week (Dec 2026).
 *  - Case of the week: pick a published case per week; a Friday 7 pm Space to discuss it is made
 *    with it (optional). Learners see it on the Learn home and Simulations, with a weekly board.
 *  - Schools: the list learners pick from. Confirm real ones, fix names, merge duplicates, and add
 *    staff (lecturers) who then see the school dashboard and can set exams.
 */

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ArrowUpRight, BadgeCheck, CalendarDays, Loader2, School as SchoolIcon, Trash2, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { AdminPage, fieldClass, FilterChips } from '@/components/admin/ui'
import { EmptyState, PageHeader, Panel, primaryButtonClass, softButtonClass, StatusBadge } from '@/components/admin/kit'
import { errorMessage } from '@/components/partners/portal/shared'
import { schoolAdminApi, type AdminCaseWeeks, type AdminSchool } from '@/components/learn/schools/schoolApi'
import { learnUrl } from '@/lib/site-hosts'
import { cn } from '@/lib/utils'

const weekLabel = (week: string) =>
  new Date(`${week}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const toInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

function WeekRow({ row, cases }: { row: AdminCaseWeeks['weeks'][number]; cases: AdminCaseWeeks['cases'] }) {
  const setWeek = useMutation(schoolAdminApi.setWeek)
  const clearWeek = useMutation(schoolAdminApi.clearWeek)
  const [slug, setSlug] = useState(row.caseSlug ?? '')
  const [note, setNote] = useState(row.note ?? '')
  const [discuss, setDiscuss] = useState(toInput(row.discussAt))
  const [space, setSpace] = useState(true)
  const [busy, setBusy] = useState(false)
  const published = cases.filter((c) => c.published)
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(done)
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t save.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className={cn('px-5 py-4', row.current && 'bg-rh-honeydew/50 dark:bg-white/[0.03]')}>
      <div className="flex flex-wrap items-center gap-2">
        <CalendarDays className="h-4 w-4 text-neutral-400" />
        <span className="text-sm font-semibold text-rh-ink dark:text-white">Week of {weekLabel(row.week)}</span>
        {row.current && <StatusBadge tone="green">This week</StatusBadge>}
        {row.past && <StatusBadge>Past</StatusBadge>}
        {row.caseSlug && <span className="text-xs text-neutral-500">{row.players} played</span>}
        {row.spaceId && <StatusBadge tone="teal">Friday Space set</StatusBadge>}
      </div>
      {!row.past && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_200px]">
          <select value={slug} onChange={(e) => setSlug(e.target.value)} className={fieldClass} aria-label="Case">
            <option value="">No case this week</option>
            {published.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.title}
              </option>
            ))}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A line from the team (optional)" maxLength={300} className={fieldClass} />
          <input type="datetime-local" value={discuss} onChange={(e) => setDiscuss(e.target.value)} className={fieldClass} aria-label="Discussion time" />
        </div>
      )}
      {!row.past && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
            <input type="checkbox" checked={space} onChange={(e) => setSpace(e.target.checked)} className="h-4 w-4 accent-rh-lime" />
            Set up the Friday Space to discuss it
          </label>
          <Button
            size="sm"
            className={primaryButtonClass}
            disabled={busy || !slug}
            onClick={() => void run(() => setWeek({ week: row.week, caseSlug: slug, note: note || undefined, discussAt: new Date(discuss).getTime(), withSpace: space }), 'Case of the week saved')}
          >
            {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null} Save
          </Button>
          {row.caseSlug && (
            <Button size="sm" variant="ghost" className="rounded-lg text-rose-600" disabled={busy} onClick={() => void run(() => clearWeek({ week: row.week }), 'Cleared')}>
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Clear
            </Button>
          )}
        </div>
      )}
      {row.past && row.caseSlug && <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{cases.find((c) => c.slug === row.caseSlug)?.title ?? row.caseSlug}</p>}
    </li>
  )
}

function CaseOfWeekPanel() {
  const data = useQuery(schoolAdminApi.weeks, {}) as AdminCaseWeeks | undefined
  return (
    <Panel title="Case of the week" description="A published case for each week, with its own board, bonus points and a Friday evening Space to discuss it.">
      {!data ? (
        <div className="flex items-center gap-2 px-5 pb-5 text-sm text-neutral-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : data.cases.every((c) => !c.published) ? (
        <EmptyState title="No published cases yet" description="Publish a simulation case first (Admin › Learn › Simulations)." />
      ) : (
        <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          {data.weeks.map((w) => (
            <WeekRow key={`${w.week}-${w.caseSlug ?? ''}`} row={w} cases={data.cases} />
          ))}
        </ul>
      )}
    </Panel>
  )
}

function SchoolRow({ school, all }: { school: AdminSchool; all: AdminSchool[] }) {
  const update = useMutation(schoolAdminApi.updateSchool)
  const merge = useMutation(schoolAdminApi.merge)
  const addStaff = useMutation(schoolAdminApi.addStaff)
  const removeStaff = useMutation(schoolAdminApi.removeStaff)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(school.name)
  const [short, setShort] = useState(school.shortName ?? '')
  const [city, setCity] = useState(school.city ?? '')
  const [email, setEmail] = useState('')
  const [into, setInto] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(done)
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t save.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="px-5 py-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 text-left">
        <SchoolIcon className="h-4 w-4 shrink-0 text-neutral-400" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-medium text-rh-ink dark:text-white">
            <span className="truncate">{school.name}</span>
            {school.shortName && <span className="text-neutral-500">({school.shortName})</span>}
            {school.verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#047857] dark:text-rh-lime" />}
          </span>
          <span className="block text-xs text-neutral-500">
            {school.members} {school.members === 1 ? 'learner' : 'learners'}
            {school.city ? ` · ${school.city}` : ''}
            {school.staff.length ? ` · ${school.staff.length} staff` : ''}
          </span>
        </span>
        {!school.verified && <StatusBadge tone="amber">Unconfirmed</StatusBadge>}
      </button>
      {open && (
        <div className="mt-3 space-y-4 rounded-xl bg-rh-canvas p-4 dark:bg-white/[0.03]">
          <div className="grid gap-2 sm:grid-cols-[1fr_120px_160px]">
            <input value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} aria-label="Name" />
            <input value={short} onChange={(e) => setShort(e.target.value)} placeholder="Short name" className={fieldClass} aria-label="Short name" />
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className={fieldClass} aria-label="City" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className={primaryButtonClass} disabled={busy} onClick={() => void run(() => update({ schoolId: school.id, name, shortName: short, city }), 'Saved')}>
              Save
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={softButtonClass}
              disabled={busy}
              onClick={() => void run(() => update({ schoolId: school.id, verified: !school.verified }), school.verified ? 'Marked unconfirmed' : 'Confirmed')}
            >
              <BadgeCheck className="mr-1.5 h-3.5 w-3.5" /> {school.verified ? 'Unconfirm' : 'Confirm it’s real'}
            </Button>
            <a href={learnUrl(`/schools/${school.id}`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-neutral-500 hover:text-rh-ink dark:hover:text-white">
              Dashboard <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Staff (see the dashboard, set exams)</p>
            <ul className="mt-2 space-y-1">
              {school.staff.map((s) => (
                <li key={s.userId} className="flex items-center gap-2 text-sm text-rh-ink dark:text-neutral-200">
                  {s.name} <span className="text-neutral-500">{s.email}</span>
                  <button type="button" aria-label="Remove" onClick={() => void run(() => removeStaff({ schoolId: school.id, userId: s.userId }), 'Removed')} className="text-neutral-400 hover:text-rose-600">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex gap-2">
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their Rehabify account email" className={fieldClass} />
              <Button size="sm" className={primaryButtonClass} disabled={busy || !email.includes('@')} onClick={() => void run(async () => { await addStaff({ schoolId: school.id, email }); setEmail('') }, 'Staff added')}>
                Add
              </Button>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">A duplicate? Merge it into</p>
            <div className="mt-2 flex gap-2">
              <select value={into} onChange={(e) => setInto(e.target.value)} className={fieldClass}>
                <option value="">Pick the school to keep</option>
                {all
                  .filter((s) => s.id !== school.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
              <Button
                size="sm"
                variant="ghost"
                className={softButtonClass}
                disabled={busy || !into}
                onClick={() => void run(() => merge({ fromId: school.id, intoId: into as AdminSchool['id'] }), 'Merged')}
              >
                Merge
              </Button>
            </div>
          </div>
        </div>
      )}
    </li>
  )
}

function SchoolsPanel() {
  const [q, setQ] = useState('')
  const rows = useQuery(schoolAdminApi.schools, q.trim() ? { q } : {}) as AdminSchool[] | undefined
  return (
    <Panel title="Schools" description="The list learners pick from. Confirm real schools, merge duplicates, and add staff who can see their school’s dashboard.">
      <div className="px-5 pb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search schools" className={fieldClass} />
      </div>
      {!rows ? (
        <div className="flex items-center gap-2 px-5 pb-5 text-sm text-neutral-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<SchoolIcon />} title="No schools yet" description="Schools appear as students pick or add them." />
      ) : (
        <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          {rows.map((s) => (
            <SchoolRow key={s.id} school={s} all={rows} />
          ))}
        </ul>
      )}
    </Panel>
  )
}

export function SchoolsAdmin() {
  const [tab, setTab] = useState<'week' | 'schools'>('week')
  return (
    <AdminPage>
      <PageHeader title="Schools & case of the week" description="Learn’s schools and cities, and the case everyone plays and discusses each week." />
      <FilterChips
        value={tab}
        onChange={setTab}
        options={[
          { value: 'week', label: 'Case of the week' },
          { value: 'schools', label: 'Schools' },
        ]}
      />
      {tab === 'week' ? <CaseOfWeekPanel /> : <SchoolsPanel />}
    </AdminPage>
  )
}
