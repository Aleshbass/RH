'use client'

/**
 * Pop-up on every admin page when an AI provider's credit is almost finished, and again when it has
 * finished (convex/aiUsage.ts sends the email, bell and push at the same moment). Each admin closes
 * each alert once.
 */

import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertTriangle, XCircle } from '@/components/icons'
import { cn } from '@/lib/utils'

type CreditAlert = { provider: string; label: string; level: 'low' | 'empty'; at: number; title: string; body: string }
const alertsRef = makeFunctionReference<'query', Record<string, never>, CreditAlert[]>('aiUsage:adminCreditAlerts')
const seenRef = makeFunctionReference<'query', { key: string }, boolean>('featureIntros:hasSeen')
const markRef = makeFunctionReference<'mutation', { key: string }, null>('featureIntros:markSeen')
const keyOf = (a: CreditAlert) => `ai-credit:${a.provider}-${a.level}-${Math.round(a.at)}`

export function AiCreditAlert() {
  const alerts = useQuery(alertsRef, {})
  if (!alerts?.length) return null
  // Finished first; each one checks for itself whether this admin has closed it
  const ordered = [...alerts].sort((a, b) => Number(b.level === 'empty') - Number(a.level === 'empty'))
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[70] flex flex-col items-end gap-3 sm:inset-x-auto sm:right-5 sm:w-[25rem]">
      {ordered.map((a) => (
        <Alert key={keyOf(a)} alert={a} />
      ))}
    </div>
  )
}

function Alert({ alert }: { alert: CreditAlert }) {
  const key = keyOf(alert)
  const seen = useQuery(seenRef, { key })
  const mark = useMutation(markRef)
  const reduce = useReducedMotion()
  const close = () => void mark({ key })
  const finished = alert.level === 'empty'
  const Icon = finished ? XCircle : AlertTriangle
  return (
    <AnimatePresence>
      {seen === false && (
        <motion.div
          role="alert"
          className="pointer-events-auto w-full rounded-2xl border border-black/[0.06] bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-rh-ink-2"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        >
          <div className="flex gap-3">
            <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white', finished ? 'bg-[#dc2626]' : 'bg-[#d9480f]')}>
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-semibold leading-snug text-rh-ink dark:text-white">{alert.title}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">{alert.body}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link href="/dashboard/admin/ai-usage" onClick={close} className="inline-flex h-9 items-center rounded-full bg-rh-lime px-4 text-[13px] font-semibold text-rh-ink transition hover:brightness-95">
                  See AI usage
                </Link>
                <button type="button" onClick={close} className="inline-flex h-9 items-center rounded-full px-3 text-[13px] font-medium text-neutral-600 transition hover:bg-black/[0.05] dark:text-neutral-300 dark:hover:bg-white/10">
                  Close
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
