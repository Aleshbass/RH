'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Search, WhatsApp, X } from '@/components/icons'
import { joyWhatsAppUrl } from '@/lib/joyWhatsApp'
import type { HelpTopic } from '@/lib/help/helpTopics'

/** /help: every question, searchable, grouped by topic (lib/help/helpTopics.ts). */
export function HelpCentre({ topics }: { topics: HelpTopic[] }) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const shown = useMemo(
    () =>
      topics
        .map((t) => ({ ...t, questions: t.questions.filter((q) => !term || `${q.question} ${q.answer}`.toLowerCase().includes(term)) }))
        .filter((t) => t.questions.length > 0),
    [topics, term]
  )

  return (
    <>
      <div className="relative mt-8 max-w-2xl">
        <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-rh-ink/40" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Refunds, home visits, receipts…"
          aria-label="Search help"
          className="h-14 w-full rounded-full border border-rh-ink/10 bg-white pl-14 pr-14 text-base placeholder:text-rh-ink/40 focus:border-rh-ink/40 focus:outline-none focus:ring-2 focus:ring-rh-ink/10 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-4 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-rh-ink/50 hover:bg-rh-canvas hover:text-rh-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {!term && (
        <nav aria-label="Topics" className="mt-6 flex flex-wrap gap-2">
          {topics.map((t) => (
            <a key={t.id} href={`#${t.id}`} className="rounded-full bg-white px-3.5 py-1.5 text-sm hover:bg-rh-ink hover:text-white">
              {t.title}
            </a>
          ))}
        </nav>
      )}

      <div className="mt-10 space-y-10">
        {shown.map((t) => (
          <section key={t.id} id={t.id} className="scroll-mt-28">
            <h2 className="text-2xl font-semibold tracking-tight">{t.title}</h2>
            <div className="mt-4 divide-y divide-rh-ink/10 rounded-3xl bg-white">
              {t.questions.map((q) => (
                <details key={q.id} id={q.id} open={Boolean(term)} className="group scroll-mt-28 px-5 sm:px-6">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium [&::-webkit-details-marker]:hidden">
                    {q.question}
                    <span aria-hidden className="text-xl leading-none text-rh-ink/40 transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <div className="pb-5 text-rh-ink/75">
                    <p>{q.answer}</p>
                    {q.link && (
                      <Link href={q.link.href} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-rh-ink underline underline-offset-4">
                        {q.link.label} <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
        {shown.length === 0 && <p className="rounded-3xl bg-white p-6 text-rh-ink/70">Nothing matches “{query.trim()}”. Ask Joy or contact us below.</p>}
      </div>

      <div className="mt-14 flex flex-col gap-4 rounded-3xl bg-rh-ink p-6 text-white sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div>
          <h2 className="text-xl font-semibold">Still need help?</h2>
          <p className="mt-1 text-white/70">Joy answers on WhatsApp any time, or contact our team.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a
            href={joyWhatsAppUrl("Hi Joy, I need some help.")}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-rh-lime px-5 text-sm font-semibold text-rh-ink hover:bg-rh-lime-deep"
          >
            <WhatsApp className="h-4 w-4" /> Ask Joy
          </a>
          <Link href="/contact" className="inline-flex h-11 items-center rounded-full border border-white/25 px-5 text-sm font-semibold hover:bg-white/10">
            Contact us
          </Link>
        </div>
      </div>
    </>
  )
}
