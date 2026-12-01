'use client'

/**
 * Admin › Learn › Simulations › a case › the conversations: the team reads learners' "talk to the
 * patient" runs (who, the score, roughly what the AI cost) and any one line by line, with what the
 * AI judged each message to be. For improving cases and spotting where learners struggle.
 */

import { useState } from 'react'
import { useQuery } from 'convex/react'
import { StatusBadge } from '@/components/admin/ui'
import { AdminDrawer } from '@/components/admin/learn/drawer'
import { LoadingBlock } from '@/components/admin/partners/shared'
import { consultApi } from '@/components/learn/sims/simApi'
import { cn } from '@/lib/utils'

type Usage = { llmCalls: number; inputTokens: number; outputTokens: number; ttsChars: number; sttSeconds: number } | null

/**
 * A rough cost in US dollars from list prices (gpt-5-mini $0.25 / $2 per million tokens in / out,
 * ElevenLabs about $0.20 per 1,000 characters, transcription about $0.006 a minute). Only a guide.
 */
export function roughCost(u: Usage) {
  if (!u) return null
  return (u.inputTokens / 1e6) * 0.25 + (u.outputTokens / 1e6) * 2 + (u.ttsChars / 1000) * 0.2 + (u.sttSeconds / 60) * 0.006
}
const money = (n: number | null) => (n === null ? '—' : n < 0.01 ? '< $0.01' : `$${n.toFixed(2)}`)

const SIGNAL: Record<string, { label: string; good: boolean }> = {
  open: { label: 'Open question', good: true },
  empathy: { label: 'Empathy', good: true },
  plain: { label: 'Plain words', good: true },
  checks: { label: 'Checked understanding', good: true },
  jargon: { label: 'Jargon', good: false },
  dismissive: { label: 'Brushed off', good: false },
  rude: { label: 'Rude', good: false },
  stacked: { label: 'Too many questions', good: false },
}

function Transcript({ attemptId }: { attemptId: string }) {
  const data = useQuery(consultApi.adminConversation, { attemptId })
  if (data === undefined) return <LoadingBlock />
  if (!data) return <p className="text-sm text-neutral-500">This conversation isn’t available.</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-xs">
        <StatusBadge tone={data.passed ? 'green' : 'neutral'}>{data.scorePct === null ? data.status : `${data.scorePct}%${data.passed ? ' · passed' : ''}`}</StatusBadge>
        {data.hintsUsed > 0 && <StatusBadge tone="amber">{data.hintsUsed} hints</StatusBadge>}
        <StatusBadge>AI cost about {money(roughCost(data.usage))}</StatusBadge>
      </div>
      <ol className="space-y-2.5">
        {data.turns.map((t) => (
          <li key={t.index} className={cn('flex flex-col', t.role === 'physio' ? 'items-end' : t.role === 'system' ? 'items-center' : 'items-start')}>
            {t.role === 'system' ? (
              <span className="rounded-full bg-black/[0.04] px-3 py-1 text-xs text-neutral-500 dark:bg-white/[0.06]">{t.text}</span>
            ) : (
              <>
                <span className="mb-0.5 px-2 text-[11px] font-semibold text-neutral-500">{t.role === 'physio' ? 'Learner' : t.name}</span>
                <span
                  className={cn(
                    'max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm leading-6',
                    t.role === 'physio' ? 'bg-rh-ink text-white dark:bg-white dark:text-rh-ink' : 'bg-black/[0.04] text-rh-ink dark:bg-white/[0.06] dark:text-white'
                  )}
                >
                  {t.text}
                </span>
                {(t.signals || t.asked.length > 0 || t.found.length > 0) && (
                  <span className={cn('mt-1 flex max-w-[92%] flex-wrap gap-1', t.role === 'physio' ? 'justify-end' : 'justify-start')}>
                    {Object.entries(t.signals ?? {})
                      .filter(([k, v]) => v && SIGNAL[k])
                      .map(([k]) => (
                        <span key={k} className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-bold', SIGNAL[k].good ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800')}>
                          {SIGNAL[k].label}
                          {k === 'jargon' && t.jargon.length ? `: ${t.jargon.join(', ')}` : ''}
                        </span>
                      ))}
                    {t.asked.map((q) => (
                      <span key={q} className="rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-semibold text-sky-900">
                        Asked: {q}
                      </span>
                    ))}
                    {t.found.map((f) => (
                      <span key={f} className="rounded-full bg-lime-100 px-2 py-0.5 text-[10.5px] font-semibold text-lime-900">
                        Found: {f}
                      </span>
                    ))}
                    {t.rapport !== null && t.role === 'physio' && <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-semibold text-neutral-600">Trust {Math.round(t.rapport)}</span>}
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {data.note && !data.note.skipped && (
        <div className="rounded-2xl border border-black/[0.06] p-3 text-sm dark:border-white/10">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-neutral-500">The learner’s note</p>
          {(['S', 'O', 'A', 'P'] as const).map((k) => (
            <p key={k} className="mt-1.5 whitespace-pre-wrap text-neutral-700 dark:text-neutral-200">
              <span className="font-bold">{k}: </span>
              {data.note!.sections[k] || '—'}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export function SimConversations({ slug }: { slug: string }) {
  const data = useQuery(consultApi.adminConversations, { slug })
  const [open, setOpen] = useState<string | null>(null)
  if (data === undefined) return <LoadingBlock />
  if (!data || data.total === 0) return <p className="text-sm text-neutral-500">No conversations yet. They appear here as learners (and the team) talk to this patient.</p>
  const costs = data.rows.map((r) => roughCost(r.usage)).filter((c): c is number => c !== null)
  const average = costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : null
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">
        <StatusBadge>{data.total} conversations</StatusBadge>
        <StatusBadge>AI cost about {money(average)} each</StatusBadge>
      </div>
      <ul className="divide-y divide-black/[0.06] overflow-hidden rounded-2xl border border-black/[0.06] dark:divide-white/10 dark:border-white/10">
        {data.rows.map((r) => (
          <li key={r.attemptId}>
            <button type="button" onClick={() => setOpen(r.attemptId)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-black/[0.02] dark:hover:bg-white/[0.04]">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-rh-ink dark:text-white">
                  {r.name}
                  {r.preview && <span className="ml-1.5 text-xs font-normal text-neutral-500">(team preview)</span>}
                </span>
                <span className="block truncate text-xs text-neutral-500">
                  {new Date(r.startedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {r.email ? ` · ${r.email}` : ''}
                </span>
              </span>
              {r.walkedOut ? (
                <StatusBadge tone="red">Walked out</StatusBadge>
              ) : r.scorePct !== null ? (
                <StatusBadge tone={r.passed ? 'green' : 'neutral'}>{r.scorePct}%</StatusBadge>
              ) : (
                <StatusBadge tone="amber">{r.stage ?? r.status}</StatusBadge>
              )}
              <span className="w-16 shrink-0 text-right text-xs tabular-nums text-neutral-500">{money(roughCost(r.usage))}</span>
            </button>
          </li>
        ))}
      </ul>
      <AdminDrawer open={Boolean(open)} onOpenChange={(o) => !o && setOpen(null)} title="Conversation" description="Every line, with what the AI judged each message to be.">
        {open && <Transcript attemptId={open} />}
      </AdminDrawer>
    </div>
  )
}
