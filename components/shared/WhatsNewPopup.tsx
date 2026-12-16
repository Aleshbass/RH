'use client'

/**
 * A one-time "What's new" card for a dashboard (clinic, physio): shown once per person, only to
 * people who had an account before the release (newcomers have nothing to compare with), and
 * never over another pop-up: it waits its turn (lib/overlayTurn.ts). Seen is stored in Convex
 * (featureIntros), so it doesn't come back on another phone or browser. A new release = a new key.
 */

import Link from 'next/link'
import { useEffect, useState, type ComponentType, type MouseEvent } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, X } from '@/components/icons'
import { endPromptTurn, whenPromptTurn } from '@/lib/overlayTurn'

const seenRef = makeFunctionReference<'query', { key: string; joinedBefore?: number }, boolean>('featureIntros:hasSeen')
const markRef = makeFunctionReference<'mutation', { key: string }, null>('featureIntros:markSeen')

export type WhatsNewItem = {
  icon: ComponentType<{ className?: string }>
  title: string
  body: string
  href?: string
  cta?: string
  /** Before the link opens, e.g. to open a form on the page already showing (preventDefault to stay) */
  onSelect?: (event: MouseEvent<HTMLAnchorElement>) => void
}

export function WhatsNewPopup({
  storageKey,
  title,
  items,
  enabled = true,
  joinedBefore,
  showUntil,
}: {
  /** featureIntros key, e.g. "clinic:whats-new-2026-12-16" */
  storageKey: string
  title: string
  items: WhatsNewItem[]
  enabled?: boolean
  /** Only for accounts made before this time (the release) */
  joinedBefore?: number
  /** Not shown after this time: old news by then */
  showUntil?: number
}) {
  const live = enabled && items.length > 0 && (showUntil === undefined || Date.now() < showUntil)
  const seen = useQuery(seenRef, live ? { key: storageKey, joinedBefore } : 'skip')
  const mark = useMutation(markRef)
  const reduce = useReducedMotion()
  const [open, setOpen] = useState(false)
  const turn = `whats-new:${storageKey}`

  // A moment after the page settles, and only when no other pop-up or tour is on screen
  useEffect(() => {
    if (seen !== false) return
    let cancel = () => undefined as void
    const timer = window.setTimeout(() => {
      cancel = whenPromptTurn(turn, () => setOpen(true))
    }, 2500)
    return () => {
      window.clearTimeout(timer)
      cancel()
    }
  }, [seen, turn])

  // Leaving the page while it's open frees the turn for the next pop-up
  useEffect(() => () => endPromptTurn(turn), [turn])

  const close = () => {
    setOpen(false)
    endPromptTurn(turn)
    void mark({ key: storageKey }).catch(() => undefined)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] flex items-end justify-center p-3 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <button type="button" aria-label="Close" className="absolute inset-0 bg-[rgb(3_8_7/0.55)] backdrop-blur-[2px]" onClick={close} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="whats-new-popup-title"
            className="relative flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-[1.75rem] bg-white shadow-2xl dark:bg-rh-ink-2"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 36, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            <div className="flex items-start justify-between gap-4 border-b border-black/[0.06] px-6 pb-4 pt-6 dark:border-white/[0.08]">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-neutral-500">What&apos;s new</p>
                <h2 id="whats-new-popup-title" className="mt-1 text-2xl font-semibold tracking-tight text-rh-ink dark:text-white">
                  {title}
                </h2>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 transition hover:bg-black/[0.05] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="flex-1 space-y-2.5 overflow-y-auto px-6 py-5">
              {items.map((item, i) => (
                <motion.li
                  key={item.title}
                  initial={reduce ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.08 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  className="flex gap-4 rounded-2xl bg-rh-canvas p-4 dark:bg-white/[0.04]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rh-ink text-rh-lime">
                    <item.icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-rh-ink dark:text-white">{item.title}</p>
                    <p className="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-300">{item.body}</p>
                    {item.href && item.cta && (
                      <Link
                        href={item.href}
                        onClick={(event) => {
                          item.onSelect?.(event)
                          close()
                        }}
                        className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-rh-ink hover:underline dark:text-white"
                      >
                        {item.cta} <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                </motion.li>
              ))}
            </ol>
            <div className="flex justify-end border-t border-black/[0.06] px-6 py-4 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={close}
                className="inline-flex h-11 items-center justify-center rounded-full bg-rh-lime px-6 text-sm font-semibold text-rh-ink transition hover:brightness-95"
              >
                Got it
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
