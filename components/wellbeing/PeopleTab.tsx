'use client'

import { useState } from 'react'
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Loader2, Pause, Play, SearchX, Users } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, FilterChips, Panel, StatusBadge, cardClass, softButtonClass, tableWrapClass } from '@/components/admin/ui'
import { RehabifyId } from '@/components/shared/RehabifyId'
import { wellbeingRefs, type PersonDetail, type ProfileStatus } from './refs'
import {
  ACTIVITY_LABEL,
  AUDIENCE_LABEL,
  DAY_PATTERN_LABEL,
  ENROLMENT_LABEL,
  FREQUENCY_LABEL,
  GOAL_LABEL,
  REASON_LABEL,
  SEND_KIND_LABEL,
  SEND_STATUS_INFO,
  STATUS_INFO,
  SUPPORT_LABEL,
  WORK_SETTING_LABEL,
  day,
  dayTime,
  errorText,
  labelFor,
  sectionLabelClass,
  usdRate,
} from './shared'

type Filter = 'all' | ProfileStatus
const PAGE = 25
const FILTERS: Filter[] = ['all', 'active', 'onboarding', 'paused', 'paused_care', 'opted_out', 'invited']

/** People: everyone with a wellbeing profile, newest first. Masked rows show the Rehabify ID only. */
export function PeopleTab() {
  const overview = useQuery(wellbeingRefs.adminOverview, {})
  const [filter, setFilter] = useState<Filter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const { results, status, loadMore } = usePaginatedQuery(wellbeingRefs.adminUsers, filter === 'all' ? {} : { status: filter }, {
    initialNumItems: PAGE,
  })

  const counts: Record<string, number> = overview?.profiles ?? {}
  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  return (
    <>
      <Panel
        title="People"
        description="Newest first. Open a row for their profile, messages and programmes."
        actions={
          <FilterChips
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((f) => ({
              value: f,
              label: f === 'all' ? 'All' : STATUS_INFO[f].label,
              count: overview ? (f === 'all' ? total : counts[f] ?? 0) : undefined,
            }))}
          />
        }
      >
        {status === 'LoadingFirstPage' ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        ) : results.length === 0 ? (
          <EmptyState icon={<Users />} title="Nobody here yet" description="People appear once they say yes to Joy Wellbeing on WhatsApp." />
        ) : (
          <>
            <div className={tableWrapClass}>
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="px-5 py-2">Person</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Wants</th>
                    <th className="px-3 py-2">Last message</th>
                    <th className="px-3 py-2">Last wrote to Joy</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((row) => {
                    // Someone a clinic or physio now looks after: Rehabify ID only (clinic patient privacy)
                    const masked = row.status === 'paused_care'
                    return (
                      <tr key={row.id} className="cursor-pointer border-b last:border-0" onClick={() => setOpenId(row.id)}>
                        <td className="px-5 py-2.5">
                          {!masked && row.name && <span className="block font-medium text-rh-ink dark:text-white">{row.name}</span>}
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                            {row.rhId ? <RehabifyId value={row.rhId} copyable={false} /> : <span>No Rehabify ID yet</span>}
                            {!masked && (AUDIENCE_LABEL[row.audience] ?? row.audience)}
                            {!masked && row.city && ` · ${row.city}`}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge tone={STATUS_INFO[row.status].tone}>{STATUS_INFO[row.status].label}</StatusBadge>
                          {row.statusReason && row.status !== 'active' && (
                            <span className="mt-0.5 block text-xs text-neutral-500">{labelFor(REASON_LABEL, row.statusReason)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                          {!masked && row.supportTypes.length ? row.supportTypes.map((s) => SUPPORT_LABEL[s] ?? s).join(', ') : '—'}
                          {!masked && row.frequency && <span className="block text-neutral-500">{labelFor(FREQUENCY_LABEL, row.frequency)}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-neutral-500">{!masked && row.lastSentAt ? day(row.lastSentAt) : '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-500">{!masked && row.lastInboundAt ? day(row.lastInboundAt) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {(status === 'CanLoadMore' || status === 'LoadingMore') && (
              <div className="flex justify-center p-4">
                <Button variant="outline" className={softButtonClass} disabled={status === 'LoadingMore'} onClick={() => loadMore(PAGE)}>
                  {status === 'LoadingMore' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Show more
                </Button>
              </div>
            )}
          </>
        )}
      </Panel>
      <PersonSheet profileId={openId} onClose={() => setOpenId(null)} />
    </>
  )
}

function PersonSheet({ profileId, onClose }: { profileId: string | null; onClose: () => void }) {
  // Keep the last person while the sheet slides closed
  const [shownId, setShownId] = useState(profileId)
  if (profileId && profileId !== shownId) setShownId(profileId)
  const data = useQuery(wellbeingRefs.adminUser, shownId ? { profileId: shownId } : 'skip')

  return (
    <Sheet open={Boolean(profileId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto border-black/[0.06] bg-rh-canvas p-0 dark:border-white/[0.08] dark:bg-rh-ink sm:max-w-xl"
      >
        {data === null ? (
          <>
            <SheetHeader className="sr-only">
              <SheetTitle>Not found</SheetTitle>
              <SheetDescription>This profile may have been removed.</SheetDescription>
            </SheetHeader>
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState icon={<SearchX />} title="We couldn’t find this person" description="Their wellbeing data may have been erased." />
            </div>
          </>
        ) : data === undefined ? (
          <div className="space-y-3 p-5">
            <SheetHeader className="sr-only">
              <SheetTitle>Loading</SheetTitle>
              <SheetDescription>Loading their wellbeing profile.</SheetDescription>
            </SheetHeader>
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-60 w-full rounded-2xl" />
          </div>
        ) : (
          <PersonBody data={data} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function PersonBody({ data }: { data: PersonDetail }) {
  const setStatus = useMutation(wellbeingRefs.adminSetUserStatus)
  const programmes = useQuery(wellbeingRefs.listProgrammes, data.enrolments.length ? {} : 'skip')
  const [busy, setBusy] = useState(false)
  const p = data.profile
  const info = STATUS_INFO[p.status]
  const canPause = p.status === 'active' || p.status === 'onboarding'
  const canResume = p.status === 'paused'

  const act = async (action: 'pause' | 'resume') => {
    setBusy(true)
    try {
      const result = await setStatus({ profileId: data.id, action })
      if (result.ok) toast.success(action === 'pause' ? 'Paused. Nothing more goes out until you or they resume.' : 'Resumed')
      else toast.error(action === 'pause' ? 'Only people who are opted in or setting up can be paused.' : 'They can’t be resumed: they haven’t agreed, or they’re no longer eligible.')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const rows: [string, string][] = data.masked
    ? []
    : [
        ['Who', labelFor(AUDIENCE_LABEL, p.audience)],
        ['Agreed', p.consent_at ? day(p.consent_at) : '—'],
        ['Joined from', p.source ?? '—'],
        ['Where', [p.city, p.country].filter(Boolean).join(', ') || '—'],
        ['Work', p.occupation ?? '—'],
        ['Their day', labelFor(DAY_PATTERN_LABEL, p.day_pattern)],
        ['Work setting', labelFor(WORK_SETTING_LABEL, p.work_setting)],
        ['Activity', labelFor(ACTIVITY_LABEL, p.activity_level)],
        ['Goals', (p.goals ?? []).map((g) => GOAL_LABEL[g] ?? g).join(', ') || '—'],
        ['Wants', (p.support_types ?? []).map((s) => SUPPORT_LABEL[s] ?? s).join(', ') || '—'],
        ['How often', `${labelFor(FREQUENCY_LABEL, p.frequency)}${p.send_time ? ` at ${p.send_time}` : ''}`],
        ['Paused until', p.paused_until ? day(p.paused_until) : '—'],
        ['Comparison group', p.holdout ? 'Yes: no routine tips, to measure the effect' : 'No'],
      ]

  return (
    <div className="space-y-4 p-5">
      <SheetHeader className="p-0 pr-8">
        <SheetTitle className="text-lg text-rh-ink dark:text-white">{data.name ?? data.rhId ?? 'Unknown'}</SheetTitle>
        <SheetDescription asChild>
          <div className="flex flex-wrap items-center gap-2">
            {data.name && <RehabifyId value={data.rhId} />}
            <StatusBadge tone={info.tone}>{info.label}</StatusBadge>
            {p.statusReason && p.status !== 'active' && <span className="text-xs text-neutral-500">{labelFor(REASON_LABEL, p.statusReason)}</span>}
          </div>
        </SheetDescription>
      </SheetHeader>

      {(canPause || canResume) && (
        <div className="flex flex-wrap gap-2">
          {canPause && (
            <Button variant="outline" className={softButtonClass} disabled={busy} onClick={() => void act('pause')}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Pause className="mr-1.5 h-4 w-4" />}
              Pause
            </Button>
          )}
          {canResume && (
            <Button variant="outline" className={softButtonClass} disabled={busy} onClick={() => void act('resume')}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Play className="mr-1.5 h-4 w-4" />}
              Resume
            </Button>
          )}
        </div>
      )}

      {data.masked ? (
        <div className={`${cardClass} p-4 text-sm text-neutral-600 dark:text-neutral-300`}>
          A clinic or independent physio now looks after this person, so wellbeing stopped by itself and their details stay private. Shown by
          Rehabify ID only.
        </div>
      ) : (
        <>
          <div className={`${cardClass} p-4`}>
            <p className={sectionLabelClass}>Profile</p>
            <dl className="mt-2 grid grid-cols-[minmax(0,9rem)_1fr] gap-x-3 gap-y-1.5 text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-neutral-500">{k}</dt>
                  <dd className="min-w-0 break-words text-rh-ink dark:text-neutral-200">{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className={`${cardClass} p-4`}>
            <p className={sectionLabelClass}>Latest messages</p>
            {data.sends.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-500">Nothing sent yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {data.sends.map((s) => {
                  const st = SEND_STATUS_INFO[s.status] ?? { label: s.status, tone: 'neutral' as const }
                  return (
                    <li key={s.id} className="space-y-1 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                        <span className="text-xs font-medium text-rh-ink dark:text-white">{SEND_KIND_LABEL[s.kind] ?? s.kind}</span>
                        {s.path && <StatusBadge>{s.path === 'template' ? 'Paid' : 'Free'}</StatusBadge>}
                        {s.replied && <StatusBadge tone="green">Replied</StatusBadge>}
                        <span className="ml-auto text-xs text-neutral-500">{dayTime(s.sentAt ?? s.queuedAt)}</span>
                      </div>
                      {s.text && <p className="whitespace-pre-line text-sm text-neutral-600 dark:text-neutral-300">{s.text}</p>}
                      <p className="text-xs text-neutral-500">
                        {[
                          s.costUsd !== null ? `Cost ${usdRate(s.costUsd)}` : null,
                          s.readAt ? `Read ${dayTime(s.readAt)}` : null,
                          s.skipReason ? `Why: ${s.skipReason.replace(/_/g, ' ')}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className={`${cardClass} p-4`}>
            <p className={sectionLabelClass}>Programmes</p>
            {data.enrolments.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-500">None.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {data.enrolments.map((e) => {
                  const programme = programmes?.find((x) => x.id === e.programmeId)
                  return (
                    <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="text-rh-ink dark:text-neutral-200">
                        {programme?.title ?? 'Programme'}{' '}
                        <span className="text-xs text-neutral-500">
                          · day {e.day}
                          {programme ? ` of ${programme.days.length}` : ''} · started {day(e.startedAt)}
                        </span>
                      </span>
                      <StatusBadge tone={e.status === 'completed' ? 'green' : e.status === 'referred' ? 'red' : e.status === 'active' ? 'teal' : 'neutral'}>
                        {ENROLMENT_LABEL[e.status] ?? e.status}
                      </StatusBadge>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
