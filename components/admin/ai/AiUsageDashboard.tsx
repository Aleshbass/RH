'use client'

/**
 * Admin › AI usage (owner, 25 Dec 2026): what every AI feature uses and costs, who the heavy users
 * are, what's left with each provider and when to top up. Counting: convex/helpers/aiMeter.ts.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useAction, useQuery } from 'convex/react'
import { Download, RefreshCw } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, FilterChips, PageHeader, Panel, StatTile, StatusBadge, downloadCsv, softButtonClass, tableWrapClass } from '@/components/admin/ui'
import { AI_AREAS, AI_PROVIDERS, isAiProvider, type AiArea } from '@/convex/helpers/aiFeatures'
import { cn } from '@/lib/utils'
import { ChartColors, ChartPanel, MixBar, RankedBars, ShareRing, StackedColumns, type Point, type Series } from './AiCharts'
import { CreditCards } from './CreditCards'
import {
  MEASURES,
  amountOf,
  areaColor,
  areaOf,
  balancesRef,
  compact,
  dayMs,
  featureLabel,
  longDate,
  overviewRef,
  peopleRef,
  refreshRef,
  share,
  shortDay,
  show,
  usd,
  whole,
  type Counters,
  type DailyRow,
  type Measure,
  type Overview,
  type People,
  type Person,
} from './aiApi'

const RANGES = [
  { value: '1', label: 'Today' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '12 months' },
] as const
type Range = (typeof RANGES)[number]['value']

const DAY = 24 * 60 * 60 * 1000
const AREA_SERIES: Series[] = AI_AREAS.map((a) => ({ key: a.key, label: a.label, color: areaColor(a.key) }))
const sum = (rows: Counters[], pick: (r: Counters) => number) => rows.reduce((n, r) => n + pick(r), 0)

/** The days of the period; past three months, weeks, so the columns stay readable. */
function buckets(from: string, to: string) {
  const days: string[] = []
  for (let t = dayMs(from); t <= dayMs(to); t += DAY) days.push(new Date(t).toISOString().slice(0, 10))
  const size = days.length > 92 ? 7 : 1
  const list: { label: string; days: string[] }[] = []
  for (let i = 0; i < days.length; i += size) {
    const part = days.slice(i, i + size)
    list.push({ label: size === 1 ? shortDay(part[0]) : `${shortDay(part[0])} – ${shortDay(part[part.length - 1])}`, days: part })
  }
  const at = new Map(list.flatMap((b, i) => b.days.map((d) => [d, i] as const)))
  return { list, at, weekly: size === 7 }
}

function change(now: number, before: number, days: number) {
  const period = days === 1 ? 'yesterday' : days === 365 ? 'the year before' : `the ${days} days before`
  if (before <= 0) return now > 0 ? `Nothing in ${days === 1 ? 'yesterday' : 'the period before'}` : undefined
  const p = Math.round(((now - before) / before) * 100)
  return p === 0 ? `Same as ${period}` : `${p > 0 ? 'Up' : 'Down'} ${Math.abs(p) > 999 ? 'over 999' : Math.abs(p)}% on ${period}`
}

/** Keeps the last answer on screen while a new period loads (no jump, no flash). */
function useKept<T>(value: T | undefined): { data: T | undefined; stale: boolean } {
  const [kept, setKept] = useState<T | undefined>(value)
  useEffect(() => {
    if (value !== undefined) setKept(value)
  }, [value])
  return { data: value ?? kept, stale: value === undefined && kept !== undefined }
}

export function AiUsageDashboard() {
  const [range, setRange] = useState<Range>('30')
  const [measure, setMeasure] = useState<Measure>('cost')
  const [area, setArea] = useState<'all' | AiArea>('all')
  const days = Number(range)

  const overview = useKept<Overview>(useQuery(overviewRef, { days }))
  const people = useKept<People>(useQuery(peopleRef, { days, ...(area === 'all' ? {} : { area }) }))
  const balances = useQuery(balancesRef, {})
  const refresh = useAction(refreshRef)
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const check = async () => {
    setRefreshing(true)
    try {
      await refresh({})
    } catch {
      // The cards keep the last figures and say when they're from
    } finally {
      setNow(Date.now())
      setRefreshing(false)
    }
  }
  // Fresh balances when the page opens (the server asks the providers at most once a minute)
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const data = overview.data
  const view = useMemo(() => (data ? summarise(data, area) : null), [data, area])

  return (
    <AdminPage>
      <ChartColors />
      <PageHeader
        title="AI usage"
        description="What every AI feature uses, who uses it most, and when to top up."
        actions={
          <>
            <Button className={softButtonClass} onClick={() => void check()} disabled={refreshing}>
              <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} />
              {refreshing ? 'Checking…' : 'Check balances'}
            </Button>
            <Button className={softButtonClass} disabled={!view?.rows.length} onClick={() => view && exportRows(view.rows)}>
              <Download className="mr-2 h-4 w-4" />
              Export
            </Button>
          </>
        }
      />

      <section aria-labelledby="ai-credit-title" className="ai-viz space-y-3">
        <h2 id="ai-credit-title" className="text-[15px] font-semibold tracking-tight text-rh-ink dark:text-white">
          What’s left, and when to top up
        </h2>
        {balances === undefined ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-60 rounded-2xl" />
            ))}
          </div>
        ) : (
          <CreditCards balances={balances.providers.filter((b) => b.configured)} now={now}>
            {balances.contacts.length > 0 && <ContactCredits contacts={balances.contacts} />}
          </CreditCards>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-2">
        <FilterChips value={range} onChange={setRange} options={RANGES.map((r) => ({ ...r }))} />
        <FilterChips value={measure} onChange={setMeasure} options={MEASURES} />
        <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
          <span className="sr-only">Area</span>
          <select value={area} onChange={(event) => setArea(event.target.value as typeof area)} className="h-8 rounded-full border-0 bg-white px-3 text-xs font-medium text-rh-ink shadow-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime dark:bg-rh-ink-2 dark:text-white">
            <option value="all">Every area</option>
            {AI_AREAS.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!view || !data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : (
        <div className={cn('ai-viz space-y-6 transition-opacity', (overview.stale || people.stale) && 'opacity-60')}>
          <Usage view={view} data={data} measure={measure} days={days} people={people.data} area={area} />
          <HeavyUsers people={people.data} measure={measure} />
          <HeavyUsers people={people.data} measure={measure} demo />
          <Failures rows={view.rows} />
          <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
            Costs are our estimate from each provider’s list prices, not their bill.
            {view.unpriced > 0 && ` ${whole(view.unpriced)} call${view.unpriced === 1 ? ' has' : 's have'} no list price we can use (YarnGPT and OpenAI’s voice), so ${view.unpriced === 1 ? 'it isn’t' : 'they aren’t'} in the cost.`}
            {data.firstDay && dayMs(data.firstDay) > dayMs(data.from) && ` Counting began on ${longDate(dayMs(data.firstDay))}.`}
            {data.capped && ' This period is too large to add up in full, so the totals are at least this much.'}
          </p>
        </div>
      )}
    </AdminPage>
  )
}

type View = {
  rows: DailyRow[]
  before: DailyRow[]
  time: ReturnType<typeof buckets>
  unpriced: number
}

function summarise(data: Overview, area: 'all' | AiArea): View {
  const rows = area === 'all' ? data.rows : data.rows.filter((r) => areaOf(r.feature) === area)
  const current = rows.filter((r) => r.day >= data.from)
  return { rows: current, before: rows.filter((r) => r.day < data.from), time: buckets(data.from, data.to), unpriced: sum(current, (r) => r.unpriced) }
}

function points(view: View, keys: string[], add: (row: DailyRow) => [string, number][]): Point[] {
  const list = view.time.list.map((b) => ({ label: b.label, values: Object.fromEntries(keys.map((k) => [k, 0])) as Record<string, number> }))
  for (const r of view.rows) {
    const i = view.time.at.get(r.day)
    if (i === undefined) continue
    for (const [key, n] of add(r)) list[i].values[key] = (list[i].values[key] ?? 0) + n
  }
  return list
}

function grouped<K extends string>(rows: DailyRow[], key: (r: DailyRow) => K, value: (r: DailyRow) => number) {
  const map = new Map<K, number>()
  for (const r of rows) map.set(key(r), (map.get(key(r)) ?? 0) + value(r))
  return [...map].map(([k, n]) => ({ key: k, value: n })).sort((a, b) => b.value - a.value)
}

const IN_OUT: Series[] = [
  { key: 'in', label: 'Read by the AI (input)', color: 'var(--ai-2)' },
  { key: 'out', label: 'Written by the AI (output)', color: 'var(--ai-1)' },
]

function Usage({ view, data, measure, days, people, area }: { view: View; data: Overview; measure: Measure; days: number; people?: People; area: 'all' | AiArea }) {
  const { rows, before } = view
  const format = (n: number) => show(n, measure)
  const total = sum(rows, (r) => amountOf(r, measure))
  const cost = sum(rows, (r) => r.costUsd)
  const tokens = sum(rows, (r) => r.inputTokens + r.outputTokens)
  const calls = sum(rows, (r) => r.calls)
  const none = rows.length === 0 ? 'Nothing used in this period yet.' : total <= 0 ? 'Nothing to show for this measure in this period.' : false

  const series = AREA_SERIES.filter((s) => area === 'all' || s.key === area)
  const present = series.filter((s) => rows.some((r) => areaOf(r.feature) === s.key))
  const byDay = points(view, series.map((s) => s.key), (r) => [[areaOf(r.feature), amountOf(r, measure)]])
  const byArea = series.map((s) => ({ ...s, value: sum(rows.filter((r) => areaOf(r.feature) === s.key), (r) => amountOf(r, measure)) }))
  const features = grouped(rows, (r) => r.feature, (r) => amountOf(r, measure)).filter((f) => f.value > 0)
  const models = grouped(rows, (r) => `${r.provider}|${r.model}`, (r) => amountOf(r, measure)).filter((m) => m.value > 0)
  const modelName = (key: string) => {
    const [provider, model] = key.split('|')
    return { label: model, sub: isAiProvider(provider) ? AI_PROVIDERS[provider] : provider }
  }
  const inOut = points(view, ['in', 'out'], (r) => [['in', r.inputTokens], ['out', r.outputTokens]])
  const voice = points(view, ['spoken'], (r) => [['spoken', r.characters]])
  const heard = points(view, ['minutes'], (r) => [['minutes', r.kind === 'listen' ? r.seconds / 60 : 0]])
  const when = view.time.weekly ? 'Each column is a week' : 'Each column is a day'
  const minutes = (n: number) => `${n > 0 && n < 10 ? n.toFixed(1) : whole(n)} min`

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Estimated cost" value={usd(cost)} hint={[data.nairaPerUsd ? `About ₦${whole(cost * data.nairaPerUsd)}` : null, change(cost, sum(before, (r) => r.costUsd), days)].filter(Boolean).join('. ')} />
        <StatTile label="Tokens" value={compact(tokens)} hint={change(tokens, sum(before, (r) => r.inputTokens + r.outputTokens), days)} info="The pieces of words the AI reads and writes. About 750 words make 1,000 tokens." />
        <StatTile label="AI calls" value={whole(calls)} hint={change(calls, sum(before, (r) => r.calls), days)} />
        <StatTile label="People using AI" value={people ? `${whole(people.count)}${people.capped ? '+' : ''}` : '—'} hint={people ? [people.count > 0 && people.costUsd > 0 ? `${usd(people.costUsd / people.count)} each on average` : null, people.demo.count > 0 ? `${whole(people.demo.count)} demo ${people.demo.count === 1 ? 'account' : 'accounts'} not counted` : null].filter(Boolean).join('. ') || undefined : undefined} />
      </div>

      <ChartPanel
        title={`${measure === 'cost' ? 'Cost' : measure === 'tokens' ? 'Tokens' : 'Calls'} over time`}
        description={when}
        legend={present}
        empty={none}
        table={{
          head: [view.time.weekly ? 'Week' : 'Day', ...present.map((s) => s.label), 'Total'],
          rows: [...byDay].reverse().map((p) => [p.label, ...present.map((s) => format(p.values[s.key])), format(present.reduce((n, s) => n + p.values[s.key], 0))]),
        }}
      >
        <StackedColumns points={byDay} series={present} format={format} height={300} />
      </ChartPanel>

      <div className="grid items-start gap-6 lg:grid-cols-5">
        <ChartPanel className="lg:col-span-2" title="Share by area" empty={none} table={{ head: ['Area', 'Amount', 'Share'], rows: byArea.map((a) => [a.label, format(a.value), share(a.value, total)]) }}>
          <ShareRing slices={byArea} total={total} format={format} caption={measure === 'cost' ? 'estimated cost' : measure === 'tokens' ? 'tokens' : 'AI calls'} />
        </ChartPanel>
        <ChartPanel
          className="lg:col-span-3"
          title="What uses it the most"
          description="Each feature, in the colour of its area"
          empty={none}
          table={{ head: ['Feature', 'Amount', 'Share'], rows: features.map((f) => [featureLabel(f.key), format(f.value), share(f.value, total)]) }}
        >
          <RankedBars rows={features.slice(0, 10).map((f) => ({ key: f.key, label: featureLabel(f.key), sub: share(f.value, total), value: f.value, color: areaColor(areaOf(f.key)) }))} format={format} />
          {features.length > 10 && <p className="px-5 pt-3 text-xs text-neutral-500 dark:text-neutral-400">{features.length - 10} more in the table.</p>}
        </ChartPanel>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ChartPanel title="Which AI model" description="The model behind each feature" empty={none} table={{ head: ['Model', 'Amount', 'Share'], rows: models.map((m) => [`${modelName(m.key).label} (${modelName(m.key).sub})`, format(m.value), share(m.value, total)]) }}>
          <RankedBars rows={models.slice(0, 8).map((m) => ({ key: m.key, ...modelName(m.key), value: m.value, color: 'var(--ai-2)' }))} format={format} />
        </ChartPanel>
        <ChartPanel
          title="Tokens read and written"
          description="Written tokens cost about five times as much"
          legend={IN_OUT}
          empty={tokens <= 0 && 'No tokens used in this period.'}
          table={{ head: ['When', 'Read', 'Written'], rows: [...inOut].reverse().map((p) => [p.label, whole(p.values.in), whole(p.values.out)]) }}
        >
          <StackedColumns points={inOut} series={IN_OUT} format={compact} height={230} />
        </ChartPanel>
        <ChartPanel title="Voice replies spoken" description="Characters turned into speech" empty={sum(rows, (r) => r.characters) <= 0 && 'No speech made in this period.'} table={{ head: ['When', 'Characters'], rows: [...voice].reverse().map((p) => [p.label, whole(p.values.spoken)]) }}>
          <StackedColumns points={voice} series={[{ key: 'spoken', label: 'characters', color: 'var(--ai-6)' }]} format={compact} height={200} />
        </ChartPanel>
        <ChartPanel title="Speech listened to" description="Minutes of audio turned into text" empty={!heard.some((p) => p.values.minutes > 0) && 'No audio heard in this period.'} table={{ head: ['When', 'Minutes'], rows: [...heard].reverse().map((p) => [p.label, minutes(p.values.minutes)]) }}>
          <StackedColumns points={heard} series={[{ key: 'minutes', label: 'of audio', color: 'var(--ai-4)' }]} format={minutes} height={200} />
        </ChartPanel>
      </div>
    </>
  )
}

const ROLES: Record<string, string> = { patient: 'Patient', physiotherapist: 'Physio', admin: 'Admin', clinic_admin: 'Clinic', learner: 'Learner', partner: 'Partner', doctor: 'Doctor', student: 'Student' }
const roleLabel = (p: Person) => (p.demo ? 'Demo account' : p.kind === 'system' ? 'Runs by itself' : p.kind === 'visitor' ? 'No account' : p.role ? (ROLES[p.role] ?? p.role.replace(/_/g, ' ')) : 'No role chosen yet')

/** Where an admin can look this person up */
const personHref = (p: Person) => (p.userId ? `/dashboard/admin/users/${p.userId}` : null)

/** Real people, or (`demo`) the made-up accounts, in their own panel that only shows when they used AI. */
function HeavyUsers({ people, measure, demo = false }: { people?: People; measure: Measure; demo?: boolean }) {
  const [all, setAll] = useState(false)
  const ranked = useMemo(
    () => [...(people?.people ?? [])].filter((p) => p.demo === demo && amountOf(p.total, measure) > 0).sort((a, b) => amountOf(b.total, measure) - amountOf(a.total, measure)).slice(0, 40),
    [people, measure, demo]
  )
  const max = ranked[0] ? amountOf(ranked[0].total, measure) : 0
  const shown = all ? ranked : ranked.slice(0, 10)
  const count = demo ? (people?.demo.count ?? 0) : (people?.count ?? 0)
  if (demo && ranked.length === 0) return null
  return (
    <Panel
      title={demo ? 'Demo and test accounts' : 'Heavy users'}
      description={demo ? `Made-up people we use for demos, films and testing, not real users. They cost ${usd(people?.demo.costUsd ?? 0)} in this period.` : 'Real people only, heaviest first. The bar shows what they used it for.'}
      info={
        demo
          ? 'Their AI use is paid for like any other, so it stays in the cost, charts and forecast above. They are left out of Heavy users and People using AI.'
          : 'Demo and test accounts are listed on their own below. People who write to Joy without an account show as a WhatsApp visitor: their number is never kept. Clinic patients show by their Rehabify number when their clinic keeps names private.'
      }
    >
      {people === undefined ? (
        <div className="space-y-2 p-5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10 rounded-lg" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState title="Nobody yet" description="People appear here as soon as they use an AI feature in this period." />
      ) : (
        <>
          <div className={tableWrapClass}>
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th scope="col" className="w-10 py-2.5 pl-5">#</th>
                  <th scope="col" className="py-2.5 pr-4">Person</th>
                  <th scope="col" className="w-[30%] py-2.5 pr-4">Used for</th>
                  <th scope="col" className="py-2.5 pr-4 text-right">Cost</th>
                  <th scope="col" className="py-2.5 pr-4 text-right">Tokens</th>
                  <th scope="col" className="py-2.5 pr-4 text-right">Calls</th>
                  <th scope="col" className="py-2.5 pr-5 text-right">Last used</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p, i) => {
                  const href = personHref(p)
                  const parts = AREA_SERIES.map((s) => ({ ...s, value: p.features.filter((f) => areaOf(f.feature) === s.key).reduce((n, f) => n + amountOf(f, measure), 0) })).filter((s) => s.value > 0)
                  const top = [...p.features].sort((a, b) => amountOf(b, measure) - amountOf(a, measure))[0]
                  return (
                    <tr key={p.person} className="border-b last:border-0">
                      <td className="py-3 pl-5 tabular-nums text-neutral-500 dark:text-neutral-400">{i + 1}</td>
                      <td className="py-3 pr-4">
                        {href ? (
                          <Link href={href} className="font-medium text-rh-ink hover:underline dark:text-white">
                            {p.name}
                          </Link>
                        ) : (
                          <span className="font-medium text-rh-ink dark:text-white">{p.name}</span>
                        )}
                        <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                          {roleLabel(p)}
                          {p.rehabifyId && p.rehabifyId !== p.name ? ` · ${p.rehabifyId}` : ''}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <MixBar parts={parts} width={max > 0 ? (amountOf(p.total, measure) / max) * 100 : 0} />
                        <span className="mt-1.5 block truncate text-xs text-neutral-500 dark:text-neutral-400">Mostly {featureLabel(top.feature)}</span>
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums">{p.total.costUsd > 0 || p.total.unpriced === 0 ? usd(p.total.costUsd) : '—'}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{compact(p.total.inputTokens + p.total.outputTokens)}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{whole(p.total.calls)}</td>
                      <td className="whitespace-nowrap py-3 pr-5 text-right text-neutral-500 dark:text-neutral-400">{longDate(p.lastAt)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs text-neutral-500 dark:text-neutral-400">
            <span>{people.capped ? 'This period is too busy to read in full, so the oldest days may be missing here.' : `${whole(count)} ${demo ? (count === 1 ? 'demo account' : 'demo accounts') : count === 1 ? 'person' : 'people'} in this period`}</span>
            {ranked.length > 10 && (
              <button type="button" onClick={() => setAll((a) => !a)} className="rounded-full px-2.5 py-1 font-medium text-rh-ink hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime dark:text-white dark:hover:bg-white/[0.06]">
                {all ? 'Show the top 10' : `Show the top ${ranked.length}`}
              </button>
            )}
          </div>
        </>
      )}
    </Panel>
  )
}

function Failures({ rows }: { rows: DailyRow[] }) {
  const failed = sum(rows, (r) => r.failed)
  const calls = sum(rows, (r) => r.calls)
  if (failed === 0) return null
  const list = grouped(rows, (r) => `${r.feature}|${r.provider}`, (r) => r.failed).filter((f) => f.value > 0)
  return (
    <ChartPanel title="Calls that failed" description={`${whole(failed)} of ${whole(calls)} calls (${share(failed, calls)}). Out of credit, too busy, or the provider was down.`} table={{ head: ['Feature', 'Failed'], rows: list.map((f) => [`${featureLabel(f.key.split('|')[0])} (${f.key.split('|')[1]})`, whole(f.value)]) }}>
      <RankedBars rows={list.slice(0, 8).map((f) => { const [feature, provider] = f.key.split('|'); return { key: f.key, label: featureLabel(feature), sub: isAiProvider(provider) ? AI_PROVIDERS[provider] : provider, value: f.value, color: '#dc2626' } })} format={whole} />
    </ChartPanel>
  )
}

const CONTACT_NAMES: Record<string, string> = { hunter: 'Hunter', apollo: 'Apollo', prospeo: 'Prospeo' }

function ContactCredits({ contacts }: { contacts: { provider: string; ok: boolean; resetDate: string | null; pools: { name: string; left: number; limit: number }[] }[] }) {
  return (
    <Panel title="Contact finders" description="Used by Employer outreach. They refill every month." bodyClassName="space-y-3 px-5 pb-5 pt-3">
      {contacts.map((c) => (
        <div key={c.provider} className="text-[13px]">
          <p className="flex items-center gap-2 font-medium text-rh-ink dark:text-white">
            {CONTACT_NAMES[c.provider] ?? c.provider}
            {!c.ok && <StatusBadge tone="amber">Not answering</StatusBadge>}
          </p>
          <p className="text-neutral-500 dark:text-neutral-400">
            {c.pools.length ? c.pools.map((p) => `${whole(p.left)} of ${whole(p.limit)} ${p.name} left`).join(', ') : 'Doesn’t say what’s left'}
            {c.resetDate ? `. Refills ${shortDay(c.resetDate)}` : ''}
          </p>
        </div>
      ))}
    </Panel>
  )
}

function exportRows(rows: DailyRow[]) {
  downloadCsv(
    `ai-usage-${rows[0].day}-to-${rows[rows.length - 1].day}.csv`,
    rows.map((r) => ({
      Day: r.day,
      Feature: featureLabel(r.feature),
      Provider: isAiProvider(r.provider) ? AI_PROVIDERS[r.provider] : r.provider,
      Model: r.model,
      Calls: r.calls,
      Failed: r.failed,
      'Tokens in': r.inputTokens,
      'Tokens out': r.outputTokens,
      'Characters spoken': r.characters,
      'Audio or video seconds': r.seconds,
      'Web searches': r.searches,
      'Estimated cost (USD)': Number(r.costUsd.toFixed(5)),
    }))
  )
}
