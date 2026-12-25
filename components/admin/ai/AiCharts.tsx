'use client'

/** The charts on Admin › AI usage. Every one has hover details and a table with the same numbers. */

import { useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Panel } from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import { shortDay } from './aiApi'

/** Colours for light and dark cards (see areaColor in aiApi.ts). `--ai-surface` is the card itself. */
export function ChartColors() {
  return (
    <style>{`
      .ai-viz{--ai-1:#d9480f;--ai-2:#2563eb;--ai-3:#e09a00;--ai-4:#7c3aed;--ai-5:#00a013;--ai-6:#ec4899;--ai-surface:#fff;--ai-grid:#ececea;--ai-axis:#737373;--ai-hover:rgb(0 0 0/.045)}
      .dark .ai-viz{--ai-1:#f0641e;--ai-2:#3b82f6;--ai-3:#c58a00;--ai-4:#8b5cf6;--ai-5:#14b52c;--ai-6:#ec4899;--ai-surface:#121c1b;--ai-grid:#243230;--ai-axis:#a3a3a3;--ai-hover:rgb(255 255 255/.06)}
      .ai-viz .recharts-surface:focus,.ai-viz .recharts-sector:focus,.ai-viz .recharts-rectangle:focus{outline:none}
    `}</style>
  )
}

export type Series = { key: string; label: string; color: string }

function Swatch({ color, line }: { color: string; line?: boolean }) {
  return <span aria-hidden className={cn('shrink-0 rounded-[3px]', line ? 'h-[3px] w-3.5' : 'h-2.5 w-2.5')} style={{ background: color }} />
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 px-5 pt-1">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
          <Swatch color={s.color} />
          {s.label}
        </li>
      ))}
    </ul>
  )
}

function TipCard({ title, rows, total }: { title: string; rows: { label: string; value: string; color?: string }[]; total?: string }) {
  return (
    <div className="min-w-[11rem] rounded-xl border border-black/[0.06] bg-white px-3 py-2.5 text-xs shadow-lift dark:border-white/10 dark:bg-rh-ink">
      <p className="mb-1.5 font-medium text-neutral-500 dark:text-neutral-400">{title}</p>
      {total && <p className="mb-1.5 text-base font-semibold text-rh-ink dark:text-white">{total}</p>}
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2">
            {r.color && <Swatch color={r.color} line />}
            <span className="font-semibold tabular-nums text-rh-ink dark:text-white">{r.value}</span>
            <span className="text-neutral-500 dark:text-neutral-400">{r.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A panel whose chart can be swapped for a table with the same numbers. */
export function ChartPanel({
  title,
  description,
  info,
  legend,
  table,
  empty,
  children,
  className,
}: {
  title: string
  description?: ReactNode
  info?: ReactNode
  legend?: Series[]
  table: { head: string[]; rows: string[][] }
  empty?: string | false
  children: ReactNode
  className?: string
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Panel
      title={title}
      description={description}
      info={info}
      className={className}
      actions={
        empty ? undefined : (
          <button
            type="button"
            onClick={() => setAsTable((t) => !t)}
            aria-pressed={asTable}
            className="rounded-full px-2.5 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-black/[0.04] hover:text-rh-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
          >
            {asTable ? 'Show chart' : 'Show table'}
          </button>
        )
      }
      bodyClassName="pb-5"
    >
      {empty ? (
        <p className="px-5 py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">{empty}</p>
      ) : asTable ? (
        <div className="mt-2 max-h-[22rem] overflow-auto px-5">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-rh-ink-2">
              <tr>
                {table.head.map((h, i) => (
                  <th key={h} scope="col" className={cn('whitespace-nowrap py-2 pr-4 text-xs font-medium text-neutral-500 last:pr-0 dark:text-neutral-400', i ? 'text-right' : 'text-left')}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {table.rows.map((row, r) => (
                <tr key={`${row[0]}-${r}`}>
                  {row.map((cell, i) => (
                    <td key={i} className={cn('whitespace-nowrap py-1.5 pr-4 last:pr-0', i ? 'text-right tabular-nums' : 'text-left font-medium')}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {legend && <Legend series={legend} />}
          {children}
        </>
      )}
    </Panel>
  )
}

export type Point = { label: string; values: Record<string, number> }

/** One column of the stack: 2px of card colour between parts, rounded only where the stack ends. */
function StackPart(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: Point; seriesKey: string; order: string[] }) {
  const { x = 0, y = 0, width = 0, height = 0, fill, payload, seriesKey, order } = props
  if (height <= 0 || width <= 0) return null
  const top = [...order].reverse().find((k) => (payload?.values[k] ?? 0) > 0) === seriesKey
  const first = order.find((k) => (payload?.values[k] ?? 0) > 0) === seriesKey
  const h = first ? height : Math.max(height - 2, Math.min(height, 1))
  const r = top ? Math.min(4, width / 2, h) : 0
  return <path fill={fill} d={`M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + h}Z`} />
}

/** Round steps (1, 2, 2.5 or 5 of something) that end just above the tallest column. */
function scale(max: number): number[] {
  if (max <= 0) return [0, 1]
  const rough = max / 4
  const unit = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= rough)!
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Number((i * step).toPrecision(12)))
}

export function StackedColumns({ points, series, format, height = 280, totalLabel = true }: { points: Point[]; series: Series[]; format: (n: number) => string; height?: number; totalLabel?: boolean }) {
  const order = series.map((s) => s.key)
  const ticks = scale(Math.max(0, ...points.map((p) => order.reduce((n, k) => n + (p.values[k] ?? 0), 0))))
  return (
    <div className="mt-3 pr-4" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--ai-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--ai-grid)' }} tick={{ fontSize: 11, fill: 'var(--ai-axis)' }} minTickGap={28} />
          <YAxis domain={[0, ticks[ticks.length - 1]]} ticks={ticks} tickFormatter={format} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--ai-axis)' }} width={64} />
          <Tooltip
            cursor={{ fill: 'var(--ai-hover)' }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as Point | undefined
              if (!active || !point) return null
              const rows = [...series].reverse().filter((s) => (point.values[s.key] ?? 0) > 0)
              const total = order.reduce((n, k) => n + (point.values[k] ?? 0), 0)
              return (
                <TipCard
                  title={point.label}
                  total={totalLabel && series.length > 1 ? format(total) : undefined}
                  rows={rows.length ? rows.map((s) => ({ label: s.label, value: format(point.values[s.key]), color: s.color })) : [{ label: 'nothing used', value: format(0) }]}
                />
              )
            }}
          />
          {series.map((s) => (
            <Bar key={s.key} dataKey={(p: Point) => p.values[s.key] ?? 0} name={s.label} stackId="a" fill={s.color} maxBarSize={24} isAnimationActive={false} shape={<StackPart seriesKey={s.key} order={order} />} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Share of the whole: a ring with the total inside, and the names and amounts beside it. */
export function ShareRing({ slices, total, format, caption }: { slices: { key: string; label: string; color: string; value: number }[]; total: number; format: (n: number) => string; caption: string }) {
  const [active, setActive] = useState<string | null>(null)
  const shown = slices.filter((s) => s.value > 0)
  const focus = shown.find((s) => s.key === active)
  return (
    <div className="flex flex-col items-center gap-5 px-5 pt-4 sm:flex-row lg:flex-col xl:flex-row">
      <div className="relative h-[188px] w-[188px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={shown} dataKey="value" nameKey="label" innerRadius={66} outerRadius={92} startAngle={90} endAngle={-270} stroke="var(--ai-surface)" strokeWidth={2} isAnimationActive={false} onMouseEnter={(_, i) => setActive(shown[i]?.key ?? null)} onMouseLeave={() => setActive(null)}>
              {shown.map((s) => (
                <Cell key={s.key} fill={s.color} opacity={!active || active === s.key ? 1 : 0.35} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center">
          <span className="text-xl font-semibold tracking-tight text-rh-ink dark:text-white">{format(focus ? focus.value : total)}</span>
          <span className="text-[11px] leading-tight text-neutral-500 dark:text-neutral-400">{focus ? focus.label : caption}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-0.5">
        {slices.map((s) => (
          <li key={s.key} onMouseEnter={() => setActive(s.value > 0 ? s.key : null)} onMouseLeave={() => setActive(null)} className={cn('flex items-center gap-2 rounded-lg px-2 py-1 text-[13px]', active === s.key && 'bg-black/[0.04] dark:bg-white/[0.06]')}>
            <Swatch color={s.color} />
            <span className="min-w-0 flex-1 truncate text-neutral-600 dark:text-neutral-300">{s.label}</span>
            <span className="font-semibold tabular-nums text-rh-ink dark:text-white">{total > 0 ? `${s.value > 0 && s.value / total < 0.01 ? '<1' : Math.round((s.value / total) * 100)}%` : '0%'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Longest first, the amount at the end of each bar. Colour says which area it belongs to. */
export function RankedBars({ rows, format }: { rows: { key: string; label: string; sub?: string; value: number; color: string }[]; format: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 0)
  return (
    <ul className="space-y-3 px-5 pt-3">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${format(r.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-rh-ink dark:text-neutral-100">
              {r.label}
              {r.sub && <span className="ml-1.5 text-xs text-neutral-500 dark:text-neutral-400">{r.sub}</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-rh-ink dark:text-white">{format(r.value)}</span>
          </div>
          <div className="h-2.5">
            <div className="h-full rounded-r-[4px]" style={{ width: `${max > 0 ? Math.max((r.value / max) * 100, r.value > 0 ? 0.6 : 0) : 0}%`, background: r.color }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** A thin bar split into areas (a person's mix). */
export function MixBar({ parts, width }: { parts: { key: string; label: string; color: string; value: number }[]; width: number }) {
  const total = parts.reduce((n, p) => n + p.value, 0)
  if (total <= 0) return null
  return (
    <div className="flex h-2 gap-[2px]" style={{ width: `${Math.max(width, 2)}%` }} role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}>
      {parts.map((p) => (
        <span key={p.key} title={`${p.label}: ${Math.round((p.value / total) * 100)}%`} className="first:rounded-l-full last:rounded-r-full" style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} />
      ))}
    </div>
  )
}

const DAY = 24 * 60 * 60 * 1000

/** The balance so far (solid) and where it is heading at today's pace (dashed), down to nothing. */
export function BalanceForecast({ history, left, runsOutAt, renewsAt, format, color, now }: { history: { day: string; left: number }[]; left: number; runsOutAt: number | null; renewsAt: number | null; format: (n: number) => string; color: string; now: number }) {
  const past = history.slice(-30).map((h) => ({ at: Date.parse(`${h.day}T12:00:00Z`), seen: h.left as number | null, ahead: null as number | null }))
  const today = { at: now, seen: left, ahead: left as number | null }
  const points: { at: number; seen: number | null; ahead: number | null }[] = [...past.filter((p) => p.at < now - DAY / 2), today]
  // Look at most 45 days ahead, and stop where the plan refills
  const horizon = Math.min(now + 45 * DAY, renewsAt && renewsAt > now ? renewsAt : Infinity)
  if (runsOutAt !== null) {
    const end = Math.min(runsOutAt, horizon)
    points.push({ at: end, seen: null, ahead: Math.max(0, left * (1 - (end - now) / (runsOutAt - now || 1))) })
  } else points.push({ at: now + 14 * DAY, seen: null, ahead: left })
  if (points.length === 2) points.unshift({ at: now - DAY, seen: left, ahead: null })
  const id = `ai-fade-${color.replace(/\W/g, '')}`
  return (
    <div className="h-[84px]" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 6, right: 6, bottom: 0, left: 6 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.18} />
              <stop offset="1" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <XAxis dataKey="at" type="number" domain={['dataMin', 'dataMax']} hide />
          <YAxis domain={[0, 'dataMax']} hide />
          <ReferenceLine y={0} stroke="var(--ai-grid)" />
          <ReferenceLine x={now} stroke="var(--ai-axis)" strokeOpacity={0.5} />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'var(--ai-axis)' }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as (typeof points)[number] | undefined
              if (!active || !p) return null
              return <TipCard title={shortDay(new Date(p.at).toISOString().slice(0, 10))} rows={[{ label: p.seen === null ? 'expected' : 'left', value: format((p.seen ?? p.ahead)!) }]} />
            }}
          />
          <Area dataKey="seen" type="linear" stroke={color} strokeWidth={2} fill={`url(#${id})`} dot={false} isAnimationActive={false} />
          <Area dataKey="ahead" type="linear" stroke={color} strokeWidth={2} strokeDasharray="4 4" fill="none" dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
